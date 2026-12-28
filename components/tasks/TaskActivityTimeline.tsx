"use client";

import ChandakLoader from "@/components/ui/ChandakLoader";
import React, { useState, useEffect } from "react";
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
  const [filter, setFilter] = useState("all");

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

  const FILTERS: { id: string; label: string; match: (a: string) => boolean }[] = [
    { id: 'all', label: 'All', match: () => true },
    { id: 'updates', label: 'Updates', match: (a) => a === 'COMMENT' || a === 'STATUS_CHANGE' || a === 'DEPARTMENT_CHANGE' },
    { id: 'people', label: 'People', match: (a) => a === 'WATCHERS_CHANGE' || a === 'ASSIGNMENT_CHANGE' },
    { id: 'files', label: 'Files', match: (a) => a.startsWith('ATTACHMENT_') },
    { id: 'dates', label: 'Dates', match: (a) => a === 'DATE_EXTENDED' },
  ];
  const isDetail = (a: string) => !FILTERS.slice(1).some((f) => f.match(a));
  const allFilters = [...FILTERS.slice(0, 2), { id: 'details', label: 'Details', match: isDetail }, ...FILTERS.slice(2)];
  const active = allFilters.find((f) => f.id === filter) || allFilters[0];
  const shown = logs.filter((l) => active.match(String(l.action || '')));
  const timeOf = (iso: string) =>
    new Date(iso).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', hour12: true, timeZone: 'Asia/Kolkata' });
  const days: { day: string; items: any[] }[] = [];
  for (const l of shown) {
    const d = formatDate(l.created_at);
    const last = days[days.length - 1];
    if (last && last.day === d) last.items.push(l);
    else days.push({ day: d, items: [l] });
  }

  return (
    <div className="space-y-3">
      {loading ? (
        <div className="flex py-8 w-full items-center justify-center"><ChandakLoader size="sm" subtitle="Loading timeline…" /></div>
      ) : (
        <>
          <div role="group" aria-label="Filter activity" className="flex flex-wrap gap-1.5">
            {allFilters.map((f) => {
              const n = logs.filter((l) => f.match(String(l.action || ''))).length;
              const on = f.id === active.id;
              return (
                <button
                  key={f.id}
                  type="button"
                  aria-pressed={on}
                  onClick={() => setFilter(f.id)}
                  className={`inline-flex h-7 items-center rounded-full border px-3 text-[12px] transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-ring ${on ? 'border-primary bg-primary font-semibold text-primary-foreground' : 'border-border bg-surface text-subtle hover:bg-surface-hover'}`}
                >
                  {f.label} {n}
                </button>
              );
            })}
          </div>
          {days.map((g) => (
            <div key={g.day}>
              <div className="pb-1 pt-2 text-[12px] font-semibold text-muted">{g.day}</div>
              <ul className="divide-y divide-border/60">
                {g.items.map((log, idx) => (
                  <li key={log.id || idx} className="grid grid-cols-[28px_minmax(0,1fr)_auto] items-start gap-2.5 py-2">
                    <span aria-hidden className="flex h-7 w-7 items-center justify-center rounded-full border border-border bg-sunken [&>svg]:h-3.5 [&>svg]:w-3.5">
                      {getActionIcon(log.action)}
                    </span>
                    <div className="min-w-0 pt-1 text-[13px] leading-relaxed text-foreground">
                      <strong className="font-semibold text-heading">{log.actor?.full_name || 'System'}</strong> {getActionText(log)}
                      {(log.action === 'COMMENT' || log.action === 'STATUS_CHANGE') && log.new_state?.message && (
                        <div className="mt-1.5 rounded-lg border border-border bg-sunken px-3 py-2 text-[13px] text-foreground">
                          <SafeHtml html={log.new_state.message} />
                        </div>
                      )}
                    </div>
                    <span className="whitespace-nowrap pt-1 text-[12px] text-muted" title={formatDateTime(log.created_at)}>
                      {timeOf(log.created_at)}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          ))}
          {shown.length === 0 && (
            <div className="py-6 text-center text-[13px] text-muted">
              {logs.length === 0 ? 'No activity on this task yet.' : 'Nothing of this kind yet.'}
            </div>
          )}
        </>
      )}
    </div>
  );
}
