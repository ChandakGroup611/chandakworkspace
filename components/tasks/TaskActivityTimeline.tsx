"use client";

import ChandakLoader from "@/components/ui/ChandakLoader";
import React, { useState, useEffect } from "react";
import { AppCard } from "@/components/ui/AppCard";
import { useTheme } from "@/components/theme/ThemeProvider";
import { Activity, Clock, CheckSquare, Edit, MessageSquare, AlertCircle, Paperclip, CalendarDays } from "lucide-react";
import { createClient } from "@/utils/supabase/client";

import SafeHtml from "@/components/ui/SafeHtml";
import { formatDate, formatDateTime } from "@/components/ui/data";

export default function TaskActivityTimeline({ taskId, refreshKey = 0 }: { taskId: string; refreshKey?: number }) {
  const { isLight: isLightMode } = useTheme();
  const supabase = createClient();
  
  const [logs, setLogs] = useState<any[]>([]);
  const [statuses, setStatuses] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    async function fetchLogs() {
      const [logsRes, statusRes] = await Promise.all([
        supabase
          .from("task_activity_logs")
          .select("*, actor:user_master!actor_id(full_name)")
          .eq("task_id", taskId)
          .order("created_at", { ascending: false }),
        supabase.from("status_master").select("id, status_name")
      ]);
        
      if (logsRes.error) {
        console.error("Error fetching task activity logs:", logsRes.error);
      }
      if (logsRes.data) {
        // Collapse historical DB trigger + manual STATUS_CHANGE duplicate pairs created within 5 seconds
        const deduped: any[] = [];
        for (const row of logsRes.data) {
          if (row.action === "STATUS_CHANGE") {
            const rowMs = new Date(row.created_at).getTime();
            const rowStatusId = row.new_state?.status_id || null;
            const matchIdx = deduped.findIndex(
              (existing) =>
                existing.action === "STATUS_CHANGE" &&
                (existing.actor_id || null) === (row.actor_id || null) &&
                (existing.new_state?.status_id || null) === rowStatusId &&
                Math.abs(new Date(existing.created_at).getTime() - rowMs) < 5000
            );
            if (matchIdx !== -1) {
              // Prefer the richer row (one that holds status_name / old_status_name / message)
              if (!deduped[matchIdx].new_state?.status_name && row.new_state?.status_name) {
                deduped[matchIdx] = row;
              }
              continue;
            }
          }
          deduped.push(row);
        }
        setLogs(deduped);
      }
      if (statusRes.data) setStatuses(statusRes.data);
      setLoading(false);
    }
    fetchLogs();
  }, [taskId, refreshKey]);

  const getActionIcon = (action: string) => {
    switch (action) {
      case 'STATUS_CHANGE': return <Activity className="h-4 w-4 text-theme-icon" />;
      case 'DEPARTMENT_CHANGE': return <Activity className="h-4 w-4 text-theme-icon" />;
      case 'CHECKLIST_UPDATE': return <CheckSquare className="h-4 w-4 text-success" />;
      case 'ATTACHMENT_ADDED': return <Paperclip className="h-4 w-4 text-theme-icon" />;
      case 'ATTACHMENT_RENAMED': return <Edit className="h-4 w-4 text-warning" />;
      case 'ATTACHMENT_DELETED': return <Paperclip className="h-4 w-4 text-danger" />;
      case 'WATCHERS_CHANGE': return <Edit className="h-4 w-4 text-theme-icon" />;
      case 'TIME_LOGGED': return <Clock className="h-4 w-4 text-theme-icon" />;
      case 'COMMENT': return <MessageSquare className="h-4 w-4 text-theme-icon" />;
      case 'EDIT': return <Edit className="h-4 w-4 text-warning" />;
      case 'DESCRIPTION_UPDATE': return <Edit className="h-4 w-4 text-warning" />;
      case 'CREATE': return <Activity className="h-4 w-4 text-theme-icon" />;
      case 'DELETE': return <AlertCircle className="h-4 w-4 text-danger" />;
      case 'RESTORE': return <Activity className="h-4 w-4 text-success" />;
      case 'ASSIGNMENT_CHANGE': return <Edit className="h-4 w-4 text-success" />;
      case 'DATE_EXTENDED': return <CalendarDays className="h-4 w-4 text-warning" />;
      default: return <AlertCircle className="h-4 w-4 text-muted" />;
    }
  };

  const getActionText = (log: any) => {
    switch (log.action) {
      case 'STATUS_CHANGE': {
        const getStatusName = (id: string) => statuses.find((s) => s.id === id)?.status_name;
        const statusName = log.new_state?.status_name || log.new_state?.status || getStatusName(log.new_state?.status_id) || 'Unknown';
        const oldStatusName = log.new_state?.old_status_name || log.new_state?.old_status || getStatusName(log.old_state?.status_id) || '';
        if (oldStatusName) {
          return `transitioned status from "${oldStatusName}" to "${statusName}"`;
        }
        return `changed status to "${statusName}"`;
      }
      case 'DEPARTMENT_CHANGE': {
        const oldDeptName = log.new_state?.old_department_name || 'None';
        const newDeptName = log.new_state?.department_name || 'None';
        return `changed department from ${oldDeptName} to ${newDeptName}`;
      }
      case 'CHECKLIST_UPDATE':
        return 'updated the task checklist';
      case 'ATTACHMENT_ADDED':
        return `attached "${log.new_state?.file_name || 'file'}"`;
      case 'ATTACHMENT_RENAMED':
        return `renamed attachment from "${log.new_state?.old_name || 'file'}" to "${log.new_state?.file_name || 'file'}"`;
      case 'ATTACHMENT_DELETED':
        return `removed attachment "${log.new_state?.file_name || 'file'}"`;
      case 'WATCHERS_CHANGE':
        return `updated watchers to: ${log.new_state?.watchers_text || 'None'}`;
      case 'TIME_LOGGED': {
        const msg = log.new_state?.description || log.new_state?.message;
        return `logged ${log.new_state?.hours ?? 0}h${msg ? ` (${msg})` : ''}`;
      }
      case 'COMMENT':
        return 'added an update comment / remarks';
      case 'CREATE':
        return 'created the task';
      case 'DELETE':
        return 'deleted the task';
      case 'RESTORE':
        return 'restored the task';
      case 'UPDATE':
        return 'updated the task details';
      case 'DESCRIPTION_UPDATE':
        return 'updated the task description';
      case 'ASSIGNMENT_CHANGE':
        return `changed the Executors to: ${log.new_state?.executors_text || 'Unknown'}`;
      case 'DATE_EXTENDED': {
        const fromD = log.new_state?.from_end_date ? formatDate(log.new_state.from_end_date) : '—';
        const toD = log.new_state?.to_end_date ? formatDate(log.new_state.to_end_date) : '—';
        const totalExt = log.new_state?.extended_days ?? 0;
        const origD = log.new_state?.original_end_date ? formatDate(log.new_state.original_end_date) : '';
        const reasonTxt = log.new_state?.reason ? ` — "${log.new_state.reason}"` : '';
        return `extended due date from ${fromD} to ${toD} (+${totalExt}d vs original${origD ? ` ${origD}` : ''})${reasonTxt}`;
      }
      default:
        return `performed action: ${log.action.toLowerCase()}`;
    }
  };

  return (
    <AppCard className={`p-5 space-y-4 border-smooth theme-card-structural shadow-sm`}>
      <div className="flex items-center gap-2 border-b pb-3 mb-4 border-border dark:border-border">
        <Clock className={`h-4 w-4 text-theme-icon`} />
        <h3 className={`text-sm font-bold tracking-tight ${"text-foreground"}`}>Activity timeline</h3>
      </div>

      {loading ? (
        <div className="flex py-8 w-full items-center justify-center"><ChandakLoader size="sm" subtitle="Loading timeline…" /></div>
      ) : (
        <div className="relative border-l border-border dark:border-border ml-3 space-y-6">
          {logs.map((log, idx) => (
            <div key={log.id || idx} className="relative pl-6 animate-in fade-in slide-in-from-bottom-2">
              <span className={`absolute -left-3.5 top-0.5 h-7 w-7 rounded-full border-4 flex items-center justify-center ${ "theme-card-structural border-border shadow-sm" }`}>
                {getActionIcon(log.action)}
              </span>
              <div className={`p-3 rounded-xl border ${
                "bg-elevated/50 border-border"
              }`}>
                <p className={`text-xs text-foreground`}>
                  <strong className={"text-theme-icon"}>
                    {log.actor?.full_name || 'System Administrator'}
                  </strong> {getActionText(log)}
                </p>
                {(log.action === 'COMMENT' || log.action === 'STATUS_CHANGE') && log.new_state?.message && (
                  <div className={`mt-2 p-2 rounded-md text-xs ${ "theme-card-structural text-muted" }`}>
                    <SafeHtml html={log.new_state.message} />
                  </div>
                )}
                <span className="text-xs text-muted font-mono mt-1 block">
                  {formatDateTime(log.created_at)}
                </span>
              </div>
            </div>
          ))}
          {logs.length === 0 && !loading && (
            <div className="text-center py-6 text-xs text-muted italic">
              No activity found for this task yet.
            </div>
          )}
        </div>
      )}
    </AppCard>
  );
}

