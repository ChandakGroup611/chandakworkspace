"use client";
import ChandakLoader from "@/components/ui/ChandakLoader";
import { toast } from 'react-toastify';

import React, { useState, useEffect } from "react";
import { AppInput } from "@/components/ui/AppInput";
import { AppButton } from "@/components/ui/AppButton";
import { Clock, Plus, Loader2 } from "lucide-react";
import { logTaskTime, getTaskDetails } from "@/lib/actions/tasks";
import { useTheme } from "@/components/theme/ThemeProvider";
import { usePermissions } from "@/hooks/usePermissions";
import { formatDateTime } from "@/components/ui/data";

export default function TaskTimeLogs({ taskId, onLogAdded }: { taskId: string; onLogAdded?: () => void }) {
  const { isLight: isLightMode } = useTheme();
  const { roleCode, userId } = usePermissions();
  const isSuperAdmin = roleCode === "SUPER_ADMIN";
  
  const [logs, setLogs] = useState<any[]>([]);
  const [estimatedHours, setEstimatedHours] = useState<number>(0);
  const [loading, setLoading] = useState(true);
  const [taskData, setTaskData] = useState<any>(null);
  
  const [hours, setHours] = useState("");
  const [description, setDescription] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    async function load() {
      try {
        const details = await getTaskDetails(taskId);
        setTaskData(details);
        setEstimatedHours(details?.estimated_hours || 0);
        setLogs(details?.custom_fields?.time_logs || []);
      } catch (e) {
        console.error(e);
      } finally {
        setLoading(false);
      }
    }
    load();
  }, [taskId]);

  const canLogTime = isSuperAdmin || (taskData && userId && (
    taskData.currentUserCanAct ||
    taskData.assigned_to === userId || 
    taskData.owner_id === userId || 
    taskData.task_assignees?.some((a: any) => a.id === userId) ||
    taskData.participants?.some((p: any) => p.user_id === userId && p.participation_role === 'EXECUTOR')
  ));

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canLogTime) {
      toast.error("You are not authorised to log time on this task.");
      return;
    }
    if (!hours || isNaN(Number(hours))) return;
    
    setIsSubmitting(true);
    try {
      const newLog = await logTaskTime(taskId, Number(hours), description);
      setLogs([...logs, newLog]);
      setHours("");
      setDescription("");
      toast.success("Time logged successfully");
      if (onLogAdded) onLogAdded();
    } catch (e: any) {
      toast.error("Failed to log time: " + e.message);
    } finally {
      setIsSubmitting(false);
    }
  };

  const totalLogged = logs.reduce((acc, log) => acc + (Number(log.hours) || 0), 0);
  const progressPercent = estimatedHours > 0 ? Math.min(100, (totalLogged / estimatedHours) * 100) : 0;

  if (loading) {
    return <div className="p-8 text-center text-xs text-muted flex justify-center"><ChandakLoader size="sm" /></div>;
  }

  return (
    <div className="space-y-6">
      {/* Summary Card */}
      <div className={`p-4 rounded-xl ${"theme-card-structural "}`}>
        <div className="flex justify-between items-end mb-2">
          <div className="space-y-1">
            <p className="text-xs font-bold text-muted">Total logged</p>
            <p className={`text-2xl font-bold text-foreground`}>{totalLogged.toFixed(1)}h</p>
          </div>
          <div className="space-y-1 text-right">
            <p className="text-xs font-bold text-muted">Estimated</p>
            <p className="text-sm font-bold text-muted">{estimatedHours > 0 ? `${estimatedHours}h` : "Not set"}</p>
          </div>
        </div>
        {estimatedHours > 0 && (
          <div className="w-full bg-elevated dark:bg-surface rounded-full h-2 mt-4 overflow-hidden">
            <div 
              className={`h-2 rounded-full ${progressPercent > 100 ? "bg-danger" : "bg-success"}`}
              style={{ width: `${Math.min(100, progressPercent)}%` }}
            />
          </div>
        )}
      </div>

      {/* Log Form */}
      {canLogTime && (
        <form onSubmit={handleSubmit} className={`p-4 rounded-xl theme-card-structural`}>
          <h4 className="text-xs font-bold text-muted mb-3 flex items-center gap-2">
            <Clock className="h-4 w-4" /> Log new time
          </h4>
          <div className="flex gap-2 mb-3">
            <AppInput 
              type="number" 
              step="0.1" 
              min="0"
              required 
              placeholder="Hours" 
              value={hours} 
              onChange={e => setHours(e.target.value)} 
              className={`w-24 ${"bg-surface"}`}
            />
            <AppInput 
              required 
              placeholder="What did you work on?" 
              value={description} 
              onChange={e => setDescription(e.target.value)} 
              className={`flex-1 ${"bg-surface"}`}
            />
          </div>
          <AppButton type="submit" disabled={isSubmitting} className="w-full bg-success hover:bg-success text-white border-0 h-9">
            {isSubmitting ? <Loader2 className="animate-spin h-4 w-4" /> : <><Plus className="h-4 w-4 mr-1" /> Save log</>}
          </AppButton>
        </form>
      )}

      {/* Log History */}
      <div className="space-y-3">
        <h4 className="text-[11px] font-bold text-muted">History</h4>
        {logs.length === 0 ? (
          <p className="text-xs text-muted text-center py-4">No time logged yet.</p>
        ) : (
          logs.slice().reverse().map(log => (
            <div key={log.id} className={`p-3 rounded-lg text-sm flex gap-3 theme-card-structural`}>
              <div className="shrink-0 font-bold text-success dark:text-success w-12">{log.hours}h</div>
              <div className="flex-1 min-w-0">
                <p className={`truncate text-foreground`}>{log.description}</p>
                <p className="text-[11px] text-muted mt-1">{formatDateTime(log.logged_at)}</p>
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
