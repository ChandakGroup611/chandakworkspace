"use client";
import ChandakLoader from "@/components/ui/ChandakLoader";
import { toast } from 'react-toastify';

import React, { useState, useEffect } from "react";
import { AppCard } from "@/components/ui/AppCard";
import { AppButton } from "@/components/ui/AppButton";
import { AppInput } from "@/components/ui/AppInput";
import { useTheme } from "@/components/theme/ThemeProvider";
import { Plus, X, Activity, Paperclip, LayoutTemplate, CalendarDays, Users, LayoutList, AlignLeft, Search, Eye, Download, ShieldCheck, Pencil, Check, Loader2, RefreshCw } from "lucide-react";
import { fetchCustomFields, createCustomField, getDepartments, initializePendingTaskAttachmentUpload } from "@/lib/actions/tasks";
import { validateFileSecurity } from "@/lib/security/file-guard";
import { createClient as createBrowserClient } from "@/utils/supabase/client";
import { fetchPriorities, fetchTasksByWorkspace, fetchStatusesByScope } from "@/lib/actions/workspaces";
import { SidePeekDrawer } from "@/components/ui/SidePeekDrawer";
import WorkloadAnalyzer from "@/components/dashboard/WorkloadAnalyzer";
import TemplateManager from "@/components/tasks/TemplateManager";
import { VoiceFieldBar } from "@/components/voice/VoiceFieldBar";
import { matchMultipleOptionsByLabel, matchOptionByLabel, parseVoiceFields, type ParsedVoiceFields } from "@/lib/voice/field-parser";
import { addDaysYYYYMMDD, diffDaysInclusiveYYYYMMDD, todayIST } from "@/lib/utils/date-utils";
import {
  diffDaysDateStr,
  formatRecurrenceDateDisplay,
  previewOccurrenceDates,
  RECURRENCE_PERIOD_LABELS,
  RECURRENCE_PERIOD_OPTIONS,
  type RecurrenceFrequency,
} from "@/lib/tasks/recurrence-dates";

export default function TaskCreationWizard({ workspaceId, initialParentTaskId, initialTaskName, initialDescription, initialAttachments, onClose, onSuccess }: { workspaceId: string, initialParentTaskId?: string, initialTaskName?: string, initialDescription?: string, initialAttachments?: any[], onClose: () => void, onSuccess: (data: any) => void }) {
  const { isLight: isLightMode } = useTheme();

  const [departmentId, setDepartmentId] = useState("");
  const [departments, setDepartments] = useState<any[]>([]);
  const [title, setTitle] = useState(initialTaskName || "");
  const [description, setDescription] = useState(initialDescription || "");
  const [linkUrl, setLinkUrl] = useState("");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [dueDays, setDueDays] = useState("");
  const [isRecurring, setIsRecurring] = useState(false);
  const [recurrencePeriod, setRecurrencePeriod] = useState<RecurrenceFrequency>("DAILY");
  const [recurrenceStartDate, setRecurrenceStartDate] = useState("");
  const [recurrenceEndDate, setRecurrenceEndDate] = useState("");

  const handleDueDaysChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const val = e.target.value;
    setDueDays(val);
    const days = parseInt(val, 10);
    if (!isNaN(days) && days > 0) {
      let currentStart = startDate;
      if (!currentStart) {
        currentStart = localTodayString;
        setStartDate(currentStart);
      }
      setEndDate(addDaysYYYYMMDD(currentStart, days - 1) || currentStart);
    }
  };

  const handleStartDateChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const newStart = e.target.value;
    setStartDate(newStart);
    if (newStart) {
      const days = parseInt(dueDays, 10);
      if (!isNaN(days) && days > 0) {
        setEndDate(addDaysYYYYMMDD(newStart, days - 1) || newStart);
      } else if (endDate) {
        const diff = diffDaysInclusiveYYYYMMDD(newStart, endDate);
        setDueDays(diff !== null && diff > 0 ? String(diff) : "");
      }
    }
  };

  const handleEndDateChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const newEnd = e.target.value;
    setEndDate(newEnd);
    if (startDate && newEnd) {
      const diff = diffDaysInclusiveYYYYMMDD(startDate, newEnd);
      setDueDays(diff !== null && diff > 0 ? String(diff) : "");
    }
  };
  
  const [customFields, setCustomFields] = useState<any[]>([]);
  const [fieldValues, setFieldValues] = useState<Record<string, string>>({});
  const [tags, setTags] = useState<string[]>([]);
  const [newTag, setNewTag] = useState("");
  const [isAddingField, setIsAddingField] = useState(false);
  const [newFieldName, setNewFieldName] = useState("");
  const [newFieldType, setNewFieldType] = useState("text");

  const localTodayString = todayIST();



  const [priorityId, setPriorityId] = useState("");
  const [priorities, setPriorities] = useState<any[]>([]);
  const [statusId, setStatusId] = useState("");
  const [statuses, setStatuses] = useState<any[]>([]);
    const [parentTaskId, setParentTaskId] = useState(initialParentTaskId || "");
  const [workspaceTasks, setWorkspaceTasks] = useState<any[]>([]);
  const [currentUserId, setCurrentUserId] = useState<string | null>(null);
  const [canManageAll, setCanManageAll] = useState(false);

  useEffect(() => {
    import("@/utils/supabase/client").then(({ createClient }) => {
      const supabase = createClient();
      supabase.auth.getUser().then(async ({ data }) => {
        if (data?.user?.id) {
          setCurrentUserId(data.user.id);
          const { data: snap } = await supabase
            .from("user_permissions_snapshot")
            .select("permission_code")
            .eq("user_id", data.user.id);
          const perms = snap?.map((s: any) => s.permission_code) || [];
          const { data: dbUser } = await supabase
            .from("user_master")
            .select("roles:role_id(code)")
            .eq("id", data.user.id)
            .maybeSingle();
          const roleCode = ((dbUser?.roles as any)?.code || "").toUpperCase();
          const isSuper = perms.includes("SUPER_ADMIN") || ['SUPER_ADMIN', 'ROLE_SUPER_ADMIN'].includes(roleCode);
          setCanManageAll(isSuper);
        }
      });
    });
  }, []);

  const availableParentTasks = React.useMemo(() => {
    if (canManageAll) return workspaceTasks;
    if (!currentUserId) return [];
    
    return workspaceTasks.filter(t => {
      const isAssignee = t.assigned_to === currentUserId || (Array.isArray(t.assignee) ? t.assignee.some((a: any) => a.id === currentUserId) : t.assignee?.id === currentUserId);
      const isCreator = t.created_by === currentUserId || t.owner_id === currentUserId;
      const isParticipant = t.participants?.some((p: any) => p.user_id === currentUserId) || 
                            t.executors?.some((e: any) => e.id === currentUserId) ||
                            t.reviewers?.some((r: any) => r.id === currentUserId);
      return isAssignee || isCreator || isParticipant;
    });
  }, [workspaceTasks, currentUserId, canManageAll]);
  const [primaryAssignee, setPrimaryAssignee] = useState<string>("");
  const [executors, setExecutors] = useState<string[]>([]);
  const [executorSearchTerm, setExecutorSearchTerm] = useState("");
  const [watchers, setWatchers] = useState<string[]>([]);
  const [watcherSearchTerm, setWatcherSearchTerm] = useState("");
  const [stakeholders, setStakeholders] = useState<any[]>([]);
  const [initLoading, setInitLoading] = useState(true);
  const [isLoading, setIsLoading] = useState(false);

  const [sprintId, setSprintId] = useState("");
  const [sprints, setSprints] = useState<any[]>([]);
  
  
  const [checklistItems, setChecklistItems] = useState<string[]>([]);
  const [newChecklistItem, setNewChecklistItem] = useState("");
  const [attachments, setAttachments] = useState<any[]>(initialAttachments || []);
  const [editingAttachmentIdx, setEditingAttachmentIdx] = useState<number | null>(null);
  const [editingAttachmentName, setEditingAttachmentName] = useState("");
  const [attachmentName, setAttachmentName] = useState("");
  const [attachmentUrl, setAttachmentUrl] = useState("");
  const [attachmentSizeKb, setAttachmentSizeKb] = useState("");

  useEffect(() => {
    async function initData() {
      setInitLoading(true);
      try {
      const m = await import("@/lib/actions/workspaces");
      const { getDepartments, fetchParentTaskParticipants } = await import("@/lib/actions/tasks");
      const effectiveParentId = parentTaskId || initialParentTaskId;
      const [fields, priorityList, existingTasks, statusList, workspaceStakeholders, sprintList, templateList, deptList] = await Promise.all([
        fetchCustomFields(workspaceId),
        fetchPriorities(workspaceId),
        fetchTasksByWorkspace(workspaceId),
        fetchStatusesByScope('TASK', workspaceId),
        effectiveParentId
          ? fetchParentTaskParticipants(effectiveParentId)
          : m.fetchWorkspaceStakeholders(workspaceId),
        m.fetchSprints(workspaceId),
        m.fetchTaskTemplates(workspaceId),
        getDepartments()
      ]);
      setCustomFields(fields);
      setPriorities(priorityList);
      if (priorityList && priorityList.length > 0) {
        setPriorityId(curr => {
          if (curr) return curr;
          const defaultPri = priorityList.find((p: any) => p.name?.toLowerCase().includes("medium") || p.name?.toLowerCase().includes("normal")) || priorityList[0];
          return defaultPri?.id || "";
        });
      }
      setWorkspaceTasks(existingTasks);
      setStatuses(statusList);
      if (statusList && statusList.length > 0) {
        setStatusId(curr => {
          if (curr) return curr;
          const defaultStat = statusList.find((s: any) => s.is_default || s.name?.toLowerCase().includes("open") || s.name?.toLowerCase().includes("to do") || s.name?.toLowerCase().includes("new")) || statusList[0];
          return defaultStat?.id || "";
        });
      }
      const finalStakeholders = workspaceStakeholders || [];
      setDepartments(deptList || []);
      setStakeholders(finalStakeholders);
      setSprints(sprintList.filter((s: any) => s.status !== 'CLOSED'));

      // Auto-apply any staged voice command from Global Voice Fill
      try {
        const draft = sessionStorage.getItem("chandak_voice_draft");
        const aiRaw = sessionStorage.getItem("chandak_voice_ai_values");
        if (draft) {
          sessionStorage.removeItem("chandak_voice_draft");
          sessionStorage.removeItem("chandak_voice_ai_values");
          const fields = parseVoiceFields(draft);
          if (aiRaw) {
            const v = JSON.parse(aiRaw);
            if (v["Subject"] || v["Task title"] || v["Title"]) fields.subject = v["Subject"] || v["Task title"] || v["Title"];
            if (v["Description"]) fields.description = v["Description"];
            if (v["Duration (Days)"] || v["Duration"]) fields.duration = String(v["Duration (Days)"] || v["Duration"]).replace(/\D/g, "") || fields.duration;
            if (v["Status"]) fields.status = v["Status"];
            if (v["Priority"]) fields.priority = v["Priority"];
            if (v["Start Date"] || v["Start date"]) fields.startDate = v["Start Date"] || v["Start date"];
            if (v["Due Date"] || v["End Date"] || v["Due date"]) fields.dueDate = v["Due Date"] || v["End Date"] || v["Due date"];
            if (v["Department"]) fields.department = v["Department"];
            if (v["Primary Assignee"] || v["Primary assignee"] || v["Assignee"]) fields.assignee = v["Primary Assignee"] || v["Primary assignee"] || v["Assignee"];
            if (v["Executors"] || v["Executives"]) fields.executors = v["Executors"] || v["Executives"];
            if (v["Watchers"]) fields.watchers = v["Watchers"];
          }
          const filled: string[] = [];
          if (fields.subject) { setTitle(fields.subject); filled.push("Task title"); }
          if (fields.description) { setDescription(fields.description); filled.push("Description"); }
          if (fields.duration) { setDueDays(fields.duration); filled.push(`Duration: ${fields.duration}d`); }
          if (fields.startDate) { setStartDate(fields.startDate); filled.push("Start Date"); }
          if (fields.dueDate) { setEndDate(fields.dueDate); filled.push("Due Date"); }
          if (fields.status && statusList) {
            const m = matchOptionByLabel(fields.status, statusList, ["name", "status_name"]);
            if (m) { setStatusId(m.id); filled.push(`Status: ${m.name}`); }
          }
          if (fields.priority && priorityList) {
            const m = matchOptionByLabel(fields.priority, priorityList, ["name", "priority_name"]);
            if (m) { setPriorityId(m.id); filled.push(`Priority: ${m.name}`); }
          }
          if (fields.department && deptList) {
            const m = matchOptionByLabel(fields.department, deptList, ["name"]);
            if (m) { setDepartmentId(m.id); filled.push(`Department: ${m.name}`); }
          }
          if (fields.assignee && finalStakeholders.length) {
            const m = matchOptionByLabel(fields.assignee, finalStakeholders, ["full_name", "email"]);
            if (m) {
              setPrimaryAssignee(m.id);
              setExecutors([m.id]);
              filled.push(`Assignee: ${m.full_name}`);
            }
          }
          if (filled.length > 0) toast.success(`Voice filled: ${filled.join(", ")}`);
        }
      } catch {}
      } finally {
        setInitLoading(false);
      }
    }
    initData();
  }, [workspaceId]);

  // Narrow eligible people strictly to parent Task participants when creating a Sub-task,
  // or back to direct workspace members when clearing Parent Task selection.
  useEffect(() => {
    let active = true;
    async function syncParentTaskScope() {
      try {
        let nextStakeholders: any[] = [];
        if (parentTaskId) {
          const { fetchParentTaskParticipants } = await import("@/lib/actions/tasks");
          nextStakeholders = (await fetchParentTaskParticipants(parentTaskId)) || [];
        } else if (workspaceId) {
          const { fetchWorkspaceStakeholders } = await import("@/lib/actions/workspaces");
          nextStakeholders = (await fetchWorkspaceStakeholders(workspaceId)) || [];
        }
        if (!active) return;
        setStakeholders(nextStakeholders);
        const allowed = new Set(nextStakeholders.map((s: any) => s.id));
        setPrimaryAssignee((prev) => (prev && !allowed.has(prev) ? "" : prev));
        setExecutors((prev) => prev.filter((id) => allowed.has(id)));
        setWatchers((prev) => prev.filter((id) => allowed.has(id)));
      } catch (err) {
        console.warn("[TaskCreationWizard] Parent scope sync warning:", err);
      }
    }
    syncParentTaskScope();
    return () => {
      active = false;
    };
  }, [parentTaskId, workspaceId]);

  const handleAddField = async () => {
    if (!newFieldName) return;
    try {
      const field = await createCustomField(workspaceId, newFieldName, newFieldType);
      setCustomFields([...customFields, field]);
      setIsAddingField(false);
      setNewFieldName("");
    } catch (e: any) {
      console.error("[TaskCreationWizard] Error:", e);
      toast.error("Database Error on Custom Field Creation: " + (e.message || e.details || JSON.stringify(e)));
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isLoading) return;

    if (!title.trim()) {
      toast.warning("Task Title is mandatory. Please enter a task title.");
      return;
    }

    if (initialParentTaskId && !parentTaskId) {
      toast.warning("Parent Task is mandatory for creating a Sub-Task. Please select or maintain a valid parent task.");
      return;
    }

    if (!description.trim()) {
      toast.warning("Execution notes (remark) is mandatory.");
      return;
    }

    const effectiveStartDate = startDate || (isRecurring ? recurrenceStartDate : "");
    const effectiveEndDate = endDate || (isRecurring ? effectiveStartDate : "");

    if (!effectiveStartDate || !effectiveEndDate) {
      toast.warning("Start date and target due date are mandatory.");
      return;
    }

    if (effectiveStartDate && effectiveStartDate < localTodayString) {
      toast.error("Start Date cannot be less than the creation date (today).");
      return;
    }

    if (effectiveStartDate && effectiveEndDate && effectiveEndDate < effectiveStartDate) {
      toast.error("Target Due Date cannot be earlier than the start date.");
      return;
    }

    if (isRecurring) {
      if (!recurrencePeriod || !recurrenceStartDate || !recurrenceEndDate) {
        toast.warning("Recurring period, recurrence start date, and recurrence end date are mandatory.");
        return;
      }
      if (recurrenceStartDate < localTodayString) {
        toast.error("Recurrence start date cannot be earlier than today.");
        return;
      }
      if (recurrenceEndDate < recurrenceStartDate) {
        toast.error("Recurrence end date cannot be earlier than recurrence start date.");
        return;
      }
    }

    if (!primaryAssignee && executors.length === 0) {
      toast.warning("You must explicitly select at least a Primary Assignee or an Executor for this task.");
      return;
    }

    if (!priorityId) {
      toast.warning("You must select a priority for this task.");
      return;
    }

    if (!statusId) {
      toast.warning("Task status is mandatory. Please select a status.");
      return;
    }

    const finalPrimary = primaryAssignee || executors[0] || null;
    const finalExecutors = Array.from(new Set([
      ...(finalPrimary ? [finalPrimary] : []),
      ...executors
    ]));
    
    // Prepare multi-assignee execution team
    const participants: any[] = [];
    finalExecutors.forEach(id => participants.push({ user_id: id, participation_role: 'EXECUTOR' }));
    
    // Add explicitly selected watchers (prevent duplicates if selected in executors)
    watchers.forEach(id => {
      if (!finalExecutors.includes(id)) {
        participants.push({ user_id: id, participation_role: 'WATCHER' });
      }
    });

    try {
      setIsLoading(true);
      const finalTags = newTag.trim() && !tags.includes(newTag.trim()) ? [...tags, newTag.trim()] : tags;
      const finalChecklistItems = newChecklistItem.trim() ? [...checklistItems, newChecklistItem.trim()] : checklistItems;

      // Upload staged files to storage via signed URLs instead of storing temporary blob: URLs
      const uploadedAttachments: { file_name: string; file_url: string; file_type: string; size: number }[] = [];
      const hasRawFiles = attachments.some((att: any) => att.file instanceof File);
      const browserSupabase = hasRawFiles ? createBrowserClient() : null;

      for (const att of attachments) {
        if (att.file instanceof File) {
          const initRes = await initializePendingTaskAttachmentUpload(att.file_name, att.file.size);
          if ((initRes as any)?.error || !(initRes as any)?.token || !(initRes as any)?.path) {
            throw new Error((initRes as any)?.error || `Failed to prepare attachment "${att.file_name}".`);
          }
          const { error: uploadErr } = await browserSupabase!.storage
            .from("ticket-attachments")
            .uploadToSignedUrl((initRes as any).path, (initRes as any).token, att.file);
          if (uploadErr) {
            throw new Error(`Failed to upload "${att.file_name}": ${uploadErr.message}`);
          }
          uploadedAttachments.push({
            file_name: att.file_name,
            file_url: (initRes as any).storageUrl,
            file_type: att.file_type || "file",
            size: att.size ?? att.file.size,
          });
        } else {
          uploadedAttachments.push({
            file_name: att.file_name,
            file_url: att.file_url,
            file_type: att.file_type,
            size: att.size,
          });
        }
      }

      await onSuccess({
        title,
        description,
        status_id: statusId,
        priority_id: priorityId,
        department_id: departmentId || null,
        start_date: effectiveStartDate,
        end_date: effectiveEndDate,
        due_days: dueDays ? parseInt(dueDays, 10) : null,
        parent_task_id: parentTaskId || null,
        sprint_id: sprintId || null,
        assigned_to: finalPrimary,
        participants,
        custom_fields: { ...fieldValues, tags: finalTags, link_url: linkUrl || null },
        checklist_items: finalChecklistItems,
        attachments: uploadedAttachments,
        recurrence: isRecurring
          ? {
              enabled: true,
              frequency: recurrencePeriod,
              start_date: recurrenceStartDate,
              end_date: recurrenceEndDate,
            }
          : undefined,
      });
    } catch (e: any) {
      console.error(e);
      toast.error(e?.message || "Failed to save task attachments.");
    } finally {
      setIsLoading(false);
    }
  };

  const applyParsedVoiceFields = (
    fields: ParsedVoiceFields,
    opts?: { statusList?: any[]; priorityList?: any[]; deptList?: any[]; stakeholderList?: any[] }
  ) => {
    const sList = opts?.statusList ?? statuses;
    const pList = opts?.priorityList ?? priorities;
    const dList = opts?.deptList ?? departments;
    const shList = opts?.stakeholderList ?? stakeholders;

    const filled: string[] = [];
    if (fields.subject) { setTitle(fields.subject); filled.push("Task title"); }
    if (fields.description) { setDescription(fields.description); filled.push("Description"); }
    if (fields.duration) { setDueDays(fields.duration); filled.push(`Duration: ${fields.duration}d`); }
    if (fields.startDate) { setStartDate(fields.startDate); filled.push("Start Date"); }
    if (fields.dueDate) { setEndDate(fields.dueDate); filled.push("Due Date"); }
    if (fields.status) {
      const m = matchOptionByLabel(fields.status, sList, ["name", "status_name"]);
      if (m) { setStatusId(m.id); filled.push(`Status: ${m.name || m.status_name}`); }
    }
    if (fields.priority) {
      const m = matchOptionByLabel(fields.priority, pList, ["name", "priority_name"]);
      if (m) { setPriorityId(m.id); filled.push(`Priority: ${m.name || m.priority_name}`); }
    }
    if (fields.department) {
      const m = matchOptionByLabel(fields.department, dList, ["name"]);
      if (m) { setDepartmentId(m.id); filled.push(`Department: ${m.name}`); }
    }
    const nextExecutors = new Set(executors);
    if (fields.assignee) {
      const m = matchOptionByLabel(fields.assignee, shList, ["full_name", "email"]);
      if (m) {
        setPrimaryAssignee(m.id);
        nextExecutors.add(m.id);
        filled.push(`Primary: ${m.full_name}`);
      }
    }
    if (fields.executors) {
      const matches = matchMultipleOptionsByLabel(fields.executors, shList, ["full_name", "email"]);
      if (matches.length > 0) {
        matches.forEach((m) => nextExecutors.add(m.id));
        filled.push(`Executors: ${matches.map((m) => m.full_name).join(", ")}`);
      }
    }
    if (fields.assignee || fields.executors) {
      const execArr = Array.from(nextExecutors);
      setExecutors(execArr);
      setWatchers((prev) => prev.filter((id) => !nextExecutors.has(id)));
    }
    if (fields.watchers) {
      const matches = matchMultipleOptionsByLabel(fields.watchers, shList, ["full_name", "email"]);
      const eligible = matches.filter((m) => !nextExecutors.has(m.id));
      if (eligible.length > 0) {
        setWatchers((prev) => Array.from(new Set([...prev, ...eligible.map((m) => m.id)])));
        filled.push(`Watchers: ${eligible.map((m) => m.full_name).join(", ")}`);
      }
    }
    return filled;
  };

  const handleVoiceApply = (fields: ParsedVoiceFields) => {
    const filled = applyParsedVoiceFields(fields);
    if (filled.length > 0) toast.success(`Voice filled: ${filled.join(", ")}`);
    else toast.info("Could not match fields. Say e.g. 'Task title is ..., Duration is 5, Status is New, Priority is High'");
    return filled;
  };

  return (
    <SidePeekDrawer
      isOpen={true}
      title={initialParentTaskId ? "New Sub-Task" : "Create new task"}
      onClose={onClose}
      width="xl"
    >
      <div className="flex flex-col h-full">
        <div className="flex-1 overflow-y-auto p-6 space-y-6">
          {initLoading && (
            <div role="status" className="flex items-center gap-2 rounded-lg border border-border bg-sunken px-3 py-2 text-xs text-muted">
              <div className="flex w-full justify-center py-6"><ChandakLoader size="sm" subtitle="Loading workspace options and members…" /></div>
            </div>
          )}
          <VoiceFieldBar entityLabel={initialParentTaskId ? "Subtask" : "Task"} onApply={handleVoiceApply} />
          
          {/* Section 1: Basic Information */}
          <div className="space-y-4">
            <div className="flex items-center gap-2 border-b border-border/40 pb-2">
              <LayoutTemplate className="h-4 w-4 text-theme-icon" />
              <h3 className="text-sm font-semibold tracking-tight text-foreground">Basic information</h3>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-muted">Task title *</label>
                <AppInput placeholder="e.g. Audit API endpoints" value={title} onChange={e => setTitle(e.target.value)} required className={"bg-surface"} />
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-muted">Task code</label>
                <AppInput disabled placeholder="[Auto-Generated]" value="[Auto-Generated]" className={"bg-elevated"} />
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mt-2">
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-muted flex items-center justify-between">
                  <span className="flex items-center gap-1">
                    <span>Parent task</span>
                    {initialParentTaskId ? (
                      <span className="text-danger font-bold">*</span>
                    ) : (
                      <span className="text-[11px] font-normal text-muted">(Optional)</span>
                    )}
                  </span>
                  {initialParentTaskId && (
                    <span className="text-[11px] font-semibold px-2 py-0.5 rounded-md bg-accent-soft text-theme-icon border border-theme-btn-primary/20">
                      Sub-Task
                    </span>
                  )}
                </label>
                <select
                  className={`w-full p-2.5 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-theme-btn-primary transition-colors cursor-pointer disabled:opacity-75 disabled:cursor-not-allowed theme-input-structural text-foreground`}
                  value={parentTaskId}
                  onChange={e => setParentTaskId(e.target.value)}
                  disabled={!!initialParentTaskId}
                  required={!!initialParentTaskId}
                >
                  {!initialParentTaskId && <option value="">-- No parent (independent task) --</option>}
                  {availableParentTasks.map(t => (
                    <option key={t.id} value={t.id}>
                      {t.code ? `[${t.code}] ` : ""}{t.title || t.subject}
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-muted">Assign to sprint</label>
                <select
                  className={`w-full p-2.5 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-theme-btn-primary transition-colors cursor-pointer ${ "theme-input-structural text-foreground" }`}
                  value={sprintId}
                  onChange={e => setSprintId(e.target.value)}
                >
                  <option value="">-- Backlog (No Sprint) --</option>
                  {sprints.map(s => (
                    <option key={s.id} value={s.id}>{s.name}</option>
                  ))}
                </select>
              </div>
            </div>
            <div className="mt-2">
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-muted flex items-center gap-1.5">
                <AlignLeft className="h-3 w-3" /> Description <span className="text-danger">*</span>
              </label>
              <textarea
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Detailed instructions, requirements, or context…"
                className={`w-full min-h-[100px] p-3 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-theme-btn-primary transition-colors resize-y theme-input-structural theme-card-structural text-foreground placeholder-muted`}
              />
            </div>
            </div>
            

          </div>

          {/* Section 2: Schedule & Priority */}
          <div className="space-y-4">
            <div className="flex items-center gap-2 border-b border-border/40 pb-2">
              <CalendarDays className="h-4 w-4 text-theme-icon" />
              <h3 className="text-sm font-semibold tracking-tight text-foreground">Schedule & priority</h3>
            </div>
            
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 mb-2">
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-muted">Duration (Days)</label>
                <AppInput 
                  type="number" 
                  min="1"
                  placeholder="e.g. 5"
                  value={dueDays} 
                  onChange={handleDueDaysChange} 
                  className={"bg-surface"} 
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-muted">Start date <span className="text-danger">*</span></label>
                <AppInput 
                  type="date" 
                  min={localTodayString} 
                  value={startDate} 
                  onChange={handleStartDateChange} 
                  className={"bg-surface"} 
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-muted">Due date <span className="text-danger">*</span></label>
                <AppInput 
                  type="date" 
                  min={startDate || localTodayString} 
                  value={endDate} 
                  onChange={handleEndDateChange} 
                  className={"bg-surface"} 
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-muted">External link (optional)</label>
                <AppInput placeholder="https://..." value={linkUrl} onChange={e => setLinkUrl(e.target.value)} className={"bg-surface"} />
              </div>
            </div>

            {/* Task Recurring Configuration */}
            <div className="rounded-xl border border-border bg-elevated/35 p-3.5 space-y-3">
              <label className="flex min-h-10 sm:min-h-8 items-center gap-2.5 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={isRecurring}
                  onChange={(e) => {
                    const checked = e.target.checked;
                    setIsRecurring(checked);
                    if (checked) {
                      const defaultRecStart = recurrenceStartDate || startDate || localTodayString;
                      setRecurrenceStartDate(defaultRecStart);
                      if (!startDate) setStartDate(defaultRecStart);
                      if (!endDate) setEndDate(defaultRecStart);
                    } else {
                      setRecurrenceStartDate("");
                      setRecurrenceEndDate("");
                    }
                  }}
                  className="h-4 w-4 rounded border-border accent-primary shrink-0"
                />
                <RefreshCw className="h-4 w-4 text-theme-icon shrink-0" aria-hidden />
                <span className="text-sm font-semibold text-foreground">Task recurring?</span>
                <span className="text-xs text-muted">
                  (Auto-create {initialParentTaskId ? "sub-tasks" : "tasks"} on schedule)
                </span>
              </label>

              {isRecurring && (
                <div className="space-y-3 border-t border-border/60 pt-3">
                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold text-muted">
                      Recurring period <span className="text-danger">*</span>
                    </label>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                      {RECURRENCE_PERIOD_OPTIONS.map((opt) => {
                        const selected = recurrencePeriod === opt.value;
                        return (
                          <AppButton
                            key={opt.value}
                            type="button"
                            size="sm"
                            variant={selected ? "primary" : "secondary"}
                            onClick={() => setRecurrencePeriod(opt.value)}
                            className="min-h-10 sm:min-h-9 justify-center"
                          >
                            {opt.label}
                          </AppButton>
                        );
                      })}
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="space-y-1.5">
                      <label className="text-xs font-semibold text-muted">
                        Recurrence start date <span className="text-danger">*</span>
                      </label>
                      <AppInput
                        type="date"
                        min={localTodayString}
                        value={recurrenceStartDate}
                        onChange={(e) => {
                          const nextStart = e.target.value;
                          setRecurrenceStartDate(nextStart);
                          if (!startDate && nextStart) setStartDate(nextStart);
                          if (!endDate && nextStart) setEndDate(nextStart);
                          if (recurrenceEndDate && nextStart && recurrenceEndDate < nextStart) {
                            setRecurrenceEndDate(nextStart);
                          }
                        }}
                        className="bg-surface"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <label className="text-xs font-semibold text-muted">
                        Recurrence end date <span className="text-danger">*</span>
                      </label>
                      <AppInput
                        type="date"
                        min={recurrenceStartDate || localTodayString}
                        value={recurrenceEndDate}
                        onChange={(e) => setRecurrenceEndDate(e.target.value)}
                        className="bg-surface"
                      />
                    </div>
                  </div>

                  {recurrenceStartDate && recurrenceEndDate && recurrenceEndDate >= recurrenceStartDate && (() => {
                    const preview = previewOccurrenceDates(
                      recurrenceStartDate,
                      recurrenceEndDate,
                      recurrencePeriod,
                      4
                    );
                    const startsToday = recurrenceStartDate === localTodayString;
                    const offsetDays =
                      startDate && endDate && endDate >= startDate
                        ? diffDaysDateStr(startDate, endDate)
                        : 0;
                    const offsetText =
                      offsetDays === 0
                        ? "Each occurrence due: same day"
                        : `Each occurrence due: +${offsetDays} day${offsetDays > 1 ? "s" : ""} after start`;
                    return (
                      <div className="rounded-lg border border-info-border bg-info-soft/45 px-3 py-2 text-xs text-foreground space-y-1">
                        <div className="font-medium">
                          Auto-creates {RECURRENCE_PERIOD_LABELS[recurrencePeriod].toLowerCase()} from{" "}
                          <span className="font-semibold">
                            {formatRecurrenceDateDisplay(recurrenceStartDate)}
                          </span>{" "}
                          to{" "}
                          <span className="font-semibold">
                            {formatRecurrenceDateDisplay(recurrenceEndDate)}
                          </span>{" "}
                          ({preview.capped ? "1000+" : preview.totalCount}{" "}
                          {preview.totalCount === 1 ? "occurrence" : "occurrences"}).
                        </div>
                        <div className="text-[11px] text-subtle">
                          {startsToday
                            ? "First occurrence creates immediately today; subsequent dates auto-create on schedule and stop after the end date."
                            : `Scheduled only — 1st occurrence will auto-create on ${formatRecurrenceDateDisplay(recurrenceStartDate)}, and no tasks will be created after ${formatRecurrenceDateDisplay(recurrenceEndDate)}.`}{" "}
                          · <span className="font-medium text-foreground">{offsetText}</span>
                        </div>
                        {preview.dates.length > 0 && (
                          <div className="text-[11px] text-muted">
                            Upcoming dates:{" "}
                            {preview.dates.map(formatRecurrenceDateDisplay).join(" · ")}
                            {preview.totalCount > preview.dates.length ? " · …" : ""}
                          </div>
                        )}
                      </div>
                    );
                  })()}
                </div>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-muted">
                  Priority <span className="text-danger">*</span>
                </label>
                <select
                  className={`w-full p-2.5 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-theme-btn-primary transition-colors cursor-pointer ${ "theme-input-structural text-foreground" }`}
                  value={priorityId}
                  onChange={e => setPriorityId(e.target.value)}
                  required
                >
                  <option value="" disabled>-- Select priority --</option>
                  {priorities.map(p => (
                    <option key={p.id} value={p.id}>{p.name}</option>
                  ))}
                </select>
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-muted">Department</label>
                <select
                  className={`w-full p-2.5 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-theme-btn-primary transition-colors cursor-pointer ${ "theme-input-structural text-foreground" }`}
                  value={departmentId}
                  onChange={e => setDepartmentId(e.target.value)}
                >
                  <option value="">-- No department --</option>
                  {departments.map(d => (
                    <option key={d.id} value={d.id}>{d.name}</option>
                  ))}
                </select>
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-muted">
                  Status <span className="text-danger">*</span>
                </label>
                <select
                  className={`w-full p-2.5 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-theme-btn-primary transition-colors cursor-pointer ${ "theme-input-structural text-foreground" }`}
                  value={statusId}
                  onChange={e => setStatusId(e.target.value)}
                  required
                >
                  <option value="" disabled>-- Select status --</option>
                  {statuses.map(s => (
                    <option key={s.id} value={s.id}>{s.name}</option>
                  ))}
                </select>
              </div>
            </div>

          </div>

          {/* Section 3: Ownership & Team */}
          <div className="space-y-4">
            <div className="flex items-center gap-2 border-b border-border/40 pb-2">
              <Users className="h-4 w-4 text-theme-icon" />
              <h3 className="text-sm font-semibold tracking-tight text-foreground">Ownership & team</h3>
            </div>

            {/* Category 1: Primary Assignee */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label className="text-xs font-semibold text-muted flex items-center gap-1.5">
                  <ShieldCheck className="h-3.5 w-3.5 text-theme-icon" />
                  Primary assignee (owner) *
                </label>
              </div>
              <select
                className="w-full h-10 px-3 text-sm rounded-lg border border-border bg-surface text-foreground focus:outline-none focus:ring-1 focus:ring-theme-btn-primary"
                value={primaryAssignee}
                onChange={e => {
                  const val = e.target.value;
                  setPrimaryAssignee(val);
                  if (val) {
                    if (!executors.includes(val)) {
                      setExecutors([...executors, val]);
                    }
                    // Only remove the newly assigned Primary Assignee from watchers; never touch other watchers
                    setWatchers(prev => prev.filter(id => id !== val));
                  }
                }}
              >
                <option value="">-- Select primary assignee --</option>
                {stakeholders.map(s => (
                  <option key={s.id} value={s.id}>
                    {s.full_name} ({s.role || 'Member'})
                  </option>
                ))}
              </select>
            </div>
            
            {/* Category 2: Executors (Execution Team) */}
            <div className="space-y-1.5 mb-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-3">
                  <label className="text-xs font-semibold text-muted flex items-center gap-1.5">
                    <Users className="h-3.5 w-3.5 text-theme-icon" />
                    Executors
                  </label>
                  <div className={`flex items-center gap-1.5 px-2 py-1 rounded transition-colors theme-card-structural border border-border/40 focus-within:border-theme-btn-primary`}>
                    <Search className="h-3 w-3 text-muted" />
                    <input 
                      type="text" 
                      placeholder="Search users…" 
                      className={`bg-transparent text-xs focus:outline-none w-32 text-foreground placeholder:text-muted`}
                      value={executorSearchTerm}
                      onChange={e => setExecutorSearchTerm(e.target.value)}
                    />
                  </div>
                </div>
                <AppButton variant="secondary" size="sm" type="button" onClick={() => {
                  if (executors.length === stakeholders.length && stakeholders.length > 0) {
                    const newExecs = primaryAssignee ? [primaryAssignee] : [];
                    setExecutors(newExecs);
                  } else {
                    const allIds = stakeholders.map(s => s.id);
                    setExecutors(allIds);
                    setWatchers(prev => prev.filter(id => !allIds.includes(id)));
                  }
                }} className="text-[11px] font-semibold text-theme-icon">
                  {executors.length === stakeholders.length && stakeholders.length > 0 ? "Clear All" : "Select All"}
                </AppButton>
              </div>
              <div className={`p-2 rounded-xl max-h-40 overflow-y-auto scrollbar-thin theme-card-structural border border-border/40`}>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-1">
                  {stakeholders.filter(s => s.full_name?.toLowerCase().includes(executorSearchTerm.toLowerCase())).map(s => (
                    <label key={s.id} className="flex items-center gap-2 text-xs text-foreground cursor-pointer hover:bg-surface/50 p-1.5 rounded-md transition-colors">
                      <input 
                        type="checkbox" 
                        className="accent-theme-btn-primary h-4 w-4 rounded" 
                        checked={executors.includes(s.id)} 
                        onChange={e => {
                          let newExecs: string[];
                          if (e.target.checked) {
                            newExecs = [...executors, s.id];
                            setWatchers(prev => prev.filter(id => id !== s.id));
                          } else {
                            if (s.id === primaryAssignee) {
                              setPrimaryAssignee("");
                            }
                            newExecs = executors.filter(id => id !== s.id);
                          }
                          setExecutors(newExecs);
                        }} 
                      />
                      <span className="truncate font-medium">{s.full_name}</span>
                      {s.id === primaryAssignee && (
                        <span className="text-[11px] bg-accent-soft text-theme-icon px-1 py-0.5 rounded font-semibold">Owner</span>
                      )}
                    </label>
                  ))}
                  {stakeholders.length === 0 && <span className="text-xs text-muted p-2">No users available in this workspace.</span>}
                </div>
              </div>
            </div>
            
            {/* Category 3: Watchers (Team / Observers) */}
            <div className="space-y-1.5 mb-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-3">
                  <label className="text-xs font-semibold text-muted flex items-center gap-1.5">
                    <Users className="h-3.5 w-3.5 text-theme-icon" />
                    Watchers
                  </label>
                  <div className={`flex items-center gap-1.5 px-2 py-1 rounded transition-colors theme-card-structural border border-border/40 focus-within:border-theme-btn-primary`}>
                    <Search className="h-3 w-3 text-muted" />
                    <input 
                      type="text" 
                      placeholder="Search users…" 
                      className={`bg-transparent text-xs focus:outline-none w-32 text-foreground placeholder:text-muted`}
                      value={watcherSearchTerm}
                      onChange={e => setWatcherSearchTerm(e.target.value)}
                    />
                  </div>
                </div>
                <AppButton variant="secondary" size="sm" type="button" onClick={() => {
                  const eligibleStakeholders = stakeholders.filter(s => !executors.includes(s.id));
                  if (watchers.length === eligibleStakeholders.length && eligibleStakeholders.length > 0) {
                    setWatchers([]);
                  } else {
                    setWatchers(eligibleStakeholders.map(s => s.id));
                  }
                }} className="text-[11px] font-semibold text-theme-icon">
                  {watchers.length > 0 && watchers.length === stakeholders.filter(s => !executors.includes(s.id)).length ? "Clear All" : "Select All"}
                </AppButton>
              </div>
              <div className={`p-2 rounded-xl max-h-36 overflow-y-auto scrollbar-thin theme-card-structural border border-border/40`}>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-1">
                  {stakeholders
                    .filter(s => !executors.includes(s.id))
                    .filter(s => s.full_name?.toLowerCase().includes(watcherSearchTerm.toLowerCase()))
                    .map(s => (
                    <label key={s.id} className="flex items-center gap-2 text-xs text-foreground cursor-pointer hover:bg-surface/50 p-1.5 rounded-md transition-colors">
                      <input 
                        type="checkbox" 
                        className="accent-theme-btn-primary h-4 w-4 rounded" 
                        checked={watchers.includes(s.id)} 
                        onChange={e => {
                          if (e.target.checked) setWatchers([...watchers, s.id]);
                          else setWatchers(watchers.filter(id => id !== s.id));
                        }} 
                      />
                      <span className="truncate font-medium">{s.full_name}</span>
                    </label>
                  ))}
                  {stakeholders.filter(s => !executors.includes(s.id)).length === 0 && (
                    <span className="text-xs text-muted p-2">
                      {stakeholders.length === 0 ? "No users available in this workspace." : "All workspace members are already assigned as executors."}
                    </span>
                  )}
                </div>
              </div>
            </div>
            
          </div>

          {/* 2x2 Grid for Tags, Checklist, Attachments, Custom Fields */}
          <div className={`w-full p-4 rounded-xl mb-1 theme-card-structural border border-border/40`}>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-x-6 gap-y-4 w-full">
              {/* Top Left: Tags & Labels */}
              <div className="w-full flex flex-col gap-2">
                <div className="flex items-center h-7">
                  <label className="text-xs font-semibold text-muted flex items-center gap-1.5">
                    Tags & labels
                  </label>
                </div>
                <div className="flex gap-2 items-center">
                  <AppInput 
                    value={newTag} 
                    onChange={e => setNewTag(e.target.value)} 
                    onKeyDown={e => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        if (newTag.trim() && !tags.includes(newTag.trim())) {
                          setTags([...tags, newTag.trim()]);
                          setNewTag("");
                        }
                      }
                    }}
                    placeholder="Type a tag…" 
                    className={`h-9 flex-1 bg-surface`}
                  />
                  <AppButton type="button" variant="primary" size="sm" className="h-9 px-3 shrink-0" onClick={() => {
                    if (newTag.trim() && !tags.includes(newTag.trim())) {
                      setTags([...tags, newTag.trim()]);
                      setNewTag("");
                    }
                  }}>Add</AppButton>
                </div>
                <div className="flex flex-wrap gap-1.5 mt-1">
                  {tags.map((tag, idx) => (
                    <span key={idx} className={`inline-flex items-center gap-1 text-xs font-semibold px-2.5 py-1 rounded-md bg-accent-soft text-theme-icon border border-theme-btn-primary/20`}>
                      {tag}
                      <button aria-label="Close" type="button" onClick={() => setTags(tags.filter(t => t !== tag))} className="hover:text-danger ml-0.5"><X className="h-3 w-3" /></button>
                    </span>
                  ))}
                </div>
              </div>

              {/* Top Right: Checklist */}
              <div className="w-full flex flex-col gap-2">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <LayoutList className="h-4 w-4 text-theme-icon" />
                    <h3 className="text-xs font-semibold text-muted">Checklist</h3>
                  </div>
                  <span className="text-[11px] font-medium text-muted bg-surface px-2 py-0.5 rounded-full border border-border/40">{checklistItems.length} items</span>
                </div>
                
                <div className="flex gap-2 items-start">
                  <div className="flex-1">
                    <AppInput 
                      value={newChecklistItem} 
                      onChange={e => setNewChecklistItem(e.target.value)} 
                      onKeyDown={e => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          if (!newChecklistItem.trim()) return;
                          setChecklistItems([...checklistItems, newChecklistItem.trim()]);
                          setNewChecklistItem("");
                        }
                      }}
                      placeholder="Add checklist item…" 
                      className={`h-9 bg-surface`}
                    />
                  </div>
                  <AppButton type="button" variant="primary" size="sm" className="h-9 px-3 shrink-0" onClick={() => {
                    if (!newChecklistItem.trim()) return;
                    setChecklistItems([...checklistItems, newChecklistItem.trim()]);
                    setNewChecklistItem("");
                  }}>Add</AppButton>
                </div>

                <div className="space-y-1.5 max-h-36 overflow-y-auto">
                  {checklistItems.map((item, index) => (
                    <div key={`${item}-${index}`} className="group flex items-center justify-between gap-2 p-2 rounded-lg bg-surface/50 border border-border/40 transition-colors">
                      <div className="flex items-center gap-2 overflow-hidden flex-1">
                        <div className="shrink-0 h-3.5 w-3.5 rounded border border-border" />
                        <span className="text-xs truncate text-foreground">{item}</span>
                      </div>
                      <button aria-label="Close"
                        type="button"
                        onClick={() => setChecklistItems(checklistItems.filter((_, i) => i !== index))}
                        className="shrink-0 p-1 rounded text-muted hover:text-danger transition-colors"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>

              {/* Bottom Left: Attachments */}
              <div className="w-full flex flex-col gap-2">
                <div className="flex items-center justify-between w-full">
                  <label className="text-xs font-semibold text-muted">Attachments</label>
                  
                  <div>
                    <input 
                      type="file" 
                      id="task-attachment" 
                      multiple
                      className="hidden" 
                      onChange={(e) => {
                        const picked = Array.from(e.target.files || []);
                        e.target.value = "";
                        if (picked.length === 0) return;
                        const staged: any[] = [];
                        for (const file of picked) {
                          const sec = validateFileSecurity(file.name, file.size);
                          if (!sec.safe) {
                            toast.error(sec.error || `File "${file.name}" is not permitted.`);
                            continue;
                          }
                          const mockUrl = URL.createObjectURL(file);
                          const fileType = file.name.split('.').pop()?.trim().toLowerCase() || "file";
                          staged.push({
                            file,
                            file_name: file.name,
                            file_url: mockUrl,
                            file_type: fileType,
                            size: file.size
                          });
                        }
                        if (staged.length > 0) {
                          setAttachments(prev => [...prev, ...staged]);
                        }
                      }}
                    />
                    <label 
                      htmlFor="task-attachment"
                      className={`flex items-center justify-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-semibold border border-border cursor-pointer transition-colors text-muted hover:text-foreground hover:border-theme-btn-primary`}
                    >
                      <Paperclip className="h-3 w-3" />
                      <span>Attach file</span>
                    </label>
                  </div>

                  <span className="text-[11px] font-medium text-muted bg-surface px-2 py-0.5 rounded-full border border-border/40">{attachments.length} files</span>
                </div>

                <div className="grid grid-cols-1 gap-2 max-h-40 overflow-y-auto">
                  {attachments.map((item, index) => {
                    const isEditingAtt = editingAttachmentIdx === index;
                    const safeViewUrl = item.file_url?.startsWith('storage:') ? `/api/proxy-attachment/${encodeURIComponent(item.file_url)}` : item.file_url;
                    return (
                    <div key={`${item.file_url}-${index}`} className="group flex flex-wrap items-center justify-between gap-2 p-2 rounded-lg bg-surface/50 border border-border/40 transition-colors">
                      {isEditingAtt ? (
                        <div className="flex flex-1 flex-wrap items-center gap-1.5">
                          <input
                            type="text"
                            value={editingAttachmentName}
                            onChange={(e) => setEditingAttachmentName(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.preventDefault();
                                const trimmed = editingAttachmentName.trim();
                                if (!trimmed) return toast.error("File name cannot be empty.");
                                const sec = validateFileSecurity(trimmed, item.size);
                                if (!sec.safe) return toast.error(sec.error || "Invalid file name.");
                                setAttachments(prev => prev.map((a, i) => i === index ? { ...a, file_name: trimmed } : a));
                                setEditingAttachmentIdx(null);
                                toast.success("File name updated");
                              } else if (e.key === 'Escape') {
                                e.preventDefault();
                                setEditingAttachmentIdx(null);
                              }
                            }}
                            className="min-w-0 flex-1 rounded border border-border bg-surface px-2 py-1 text-xs text-foreground"
                            aria-label="Edit attachment name"
                            autoFocus
                          />
                          <AppButton
                            type="button"
                            variant="primary"
                            size="sm"
                            onClick={() => {
                              const trimmed = editingAttachmentName.trim();
                              if (!trimmed) return toast.error("File name cannot be empty.");
                              const sec = validateFileSecurity(trimmed, item.size);
                              if (!sec.safe) return toast.error(sec.error || "Invalid file name.");
                              setAttachments(prev => prev.map((a, i) => i === index ? { ...a, file_name: trimmed } : a));
                              setEditingAttachmentIdx(null);
                              toast.success("File name updated");
                            }}
                            className="h-7 px-2 text-xs"
                          >
                            <Check className="h-3 w-3" /> Save
                          </AppButton>
                          <AppButton
                            type="button"
                            variant="ghost"
                            size="sm"
                            onClick={() => setEditingAttachmentIdx(null)}
                            className="h-7 px-2 text-xs"
                          >
                            Cancel
                          </AppButton>
                        </div>
                      ) : (
                        <>
                          <div className="flex items-center gap-2 overflow-hidden flex-1 min-w-0">
                            <div className="shrink-0 h-6 w-6 rounded flex items-center justify-center text-[11px] font-bold bg-accent-soft text-theme-icon">
                              {(item.file_type || "file").substring(0,3).toUpperCase()}
                            </div>
                            <div className="flex flex-col min-w-0">
                              <span className="text-xs font-medium truncate text-foreground" title={item.file_name}>{item.file_name}</span>
                              <span className="text-[11px] text-muted">{item.size ? `${(item.size / 1024).toFixed(1)} KB` : "Attached"}</span>
                            </div>
                          </div>
                          <div className="flex items-center gap-1 shrink-0">
                            <AppButton aria-label="View" variant="ghost"
                              size="sm"
                              type="button"
                              onClick={() => window.open(safeViewUrl, '_blank')}
                              className="p-1 h-auto text-muted hover:text-foreground"
                              title="View"
                            >
                              <Eye className="h-3.5 w-3.5" />
                            </AppButton>
                            <AppButton aria-label="Download" variant="ghost"
                              size="sm"
                              type="button"
                              onClick={() => {
                                const link = document.createElement('a');
                                link.href = safeViewUrl;
                                link.download = item.file_name;
                                document.body.appendChild(link);
                                link.click();
                                document.body.removeChild(link);
                              }}
                              className="p-1 h-auto text-muted hover:text-foreground"
                              title="Download"
                            >
                              <Download className="h-3.5 w-3.5" />
                            </AppButton>
                            <AppButton aria-label="Edit" variant="ghost"
                              size="sm"
                              type="button"
                              onClick={() => {
                                setEditingAttachmentIdx(index);
                                setEditingAttachmentName(item.file_name);
                              }}
                              className="p-1 h-auto text-muted hover:text-foreground"
                              title="Edit file name"
                            >
                              <Pencil className="h-3.5 w-3.5" />
                            </AppButton>
                            <AppButton aria-label="Remove" variant="ghost"
                              size="sm"
                              type="button"
                              onClick={() => {
                                if (item.file_url?.startsWith('blob:')) URL.revokeObjectURL(item.file_url);
                                if (editingAttachmentIdx === index) setEditingAttachmentIdx(null);
                                setAttachments(attachments.filter((_, i) => i !== index));
                              }}
                              className="p-1 h-auto text-danger hover:bg-danger/10"
                              title="Remove"
                            >
                              <X className="h-3.5 w-3.5" />
                            </AppButton>
                          </div>
                        </>
                      )}
                    </div>
                  );})}
                </div>
              </div>

              {/* Bottom Right: Custom Fields */}
              <div className="w-full flex flex-col gap-2">
                <div className="flex items-center justify-between border-b border-border/40 pb-2">
                  <div className="flex items-center gap-2">
                    <Activity className="h-4 w-4 text-theme-icon" />
                    <h3 className="text-xs font-semibold text-muted">Custom fields</h3>
                  </div>
                  <AppButton variant="ghost" 
                    size="sm"
                    type="button" 
                    onClick={() => setIsAddingField(!isAddingField)}
                    className="p-1 h-auto text-xs font-semibold text-theme-icon hover:bg-accent-soft"
                  >
                    <Plus className="h-3 w-3 mr-1" /> New field
                  </AppButton>
                </div>

                {isAddingField && (
                  <div className="p-3 rounded-lg border border-border/60 bg-surface/50 flex flex-col sm:flex-row items-end gap-2">
                    <div className="w-full sm:flex-1 space-y-1">
                      <label className="text-[11px] font-semibold text-muted">Field name</label>
                      <AppInput 
                        placeholder="e.g. Jira ticket URL" 
                        value={newFieldName} 
                        onChange={e => setNewFieldName(e.target.value)} 
                        onKeyDown={e => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            handleAddField();
                          }
                        }}
                        className="h-8 text-xs bg-surface"
                      />
                    </div>
                    <div className="w-full sm:flex-1 space-y-1">
                      <label className="text-[11px] font-semibold text-muted">Data type</label>
                      <select 
                        className="w-full h-8 px-2 rounded-md text-xs bg-surface border border-border text-foreground focus:outline-none focus:ring-1 focus:ring-theme-btn-primary"
                        value={newFieldType}
                        onChange={e => setNewFieldType(e.target.value)}
                      >
                        <option value="text">Text</option>
                        <option value="number">Numeric</option>
                        <option value="date">Date</option>
                      </select>
                    </div>
                    <AppButton type="button" variant="primary" size="sm" onClick={handleAddField} className="h-8 px-3">Save</AppButton>
                  </div>
                )}

                <div className="grid grid-cols-1 gap-2 max-h-36 overflow-y-auto">
                  {customFields.map(f => (
                    <div key={f.field_key} className="space-y-1">
                      <label className="text-xs font-semibold text-muted">{f.field_name}</label>
                      <AppInput 
                        type={f.field_type === 'number' ? 'number' : f.field_type === 'date' ? 'date' : 'text'}
                        value={fieldValues[f.field_key] || ""} 
                        onChange={e => setFieldValues({...fieldValues, [f.field_key]: e.target.value})} 
                        className="h-8 text-xs bg-surface"
                      />
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
          
          {/* Drawer Footer */}
          <div className="p-6 border-t border-border/40 bg-background flex justify-end gap-3 shrink-0">
            <AppButton variant="ghost" type="button" onClick={onClose} disabled={isLoading}>Cancel</AppButton>
            <AppButton variant="primary" onClick={handleSubmit} disabled={isLoading}>
              {isLoading ? "Saving..." : initialParentTaskId ? "Create Sub-Task" : "Create Task"}
            </AppButton>
          </div>
        </div>
      </div>
    </SidePeekDrawer>
  );
}

