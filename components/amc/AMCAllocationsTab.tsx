"use client";
import { toast } from 'react-toastify';

import React, { useState, useEffect } from "react";
import { AppCard } from "@/components/ui/AppCard";
import { AppButton } from "@/components/ui/AppButton";
import { UserCheck, Search, Filter, Shield, Clock, ArrowRight, UserX, UserMinus, Loader2 } from "lucide-react";
import { saveAMCEntity, deleteAMCEntity } from "@/lib/actions/amc-client";
import { createClient } from "@/utils/supabase/client";
import { confirmAction } from "@/components/ui/feedback/confirm";
import { formatDate } from "@/components/ui/data";

interface AMCAllocationsTabProps {
  amcId: string;
  isLightMode: boolean;
  onUpdate: () => void;
}

export function AMCAllocationsTab({ amcId, isLightMode, onUpdate }: AMCAllocationsTabProps) {
  const supabase = createClient();
  const [allocations, setAllocations] = useState<any[]>([]);
  const [users, setUsers] = useState<any[]>([]);
  const [searchQuery, setSearchQuery] = useState("");
  const [loading, setLoading] = useState(true);
  const [processingId, setProcessingId] = useState<string | null>(null);
  const [transferringId, setTransferringId] = useState<string | null>(null);
  const [totalLicenses, setTotalLicenses] = useState(0);
  const [reportedUsedLicenses, setReportedUsedLicenses] = useState(0);

  useEffect(() => {
    fetchData();
  }, [amcId]);

  const fetchData = async () => {
    setLoading(true);
    try {
      const { data: amcData } = await supabase
        .from('software_amc')
        .select('total_licenses, used_licenses')
        .eq('id', amcId)
        .single();
      
      if (amcData) {
        setTotalLicenses(amcData.total_licenses || 0);
        setReportedUsedLicenses(amcData.used_licenses || 0);
      }

      const { data: allocData } = await supabase
        .from('amc_license_allocations')
        .select(`
          id, allocated_at, 
          user_master:user_id (id, full_name, email, department_id),
          allocator:allocated_by (full_name)
        `)
        .eq('amc_id', amcId)
        .eq('status', 'Active');
      
      setAllocations(allocData || []);

      const assignedUserIds = (allocData || []).map((a: any) => a.user_master?.id);

      const { fetchModuleScopedUsersAction } = await import("@/lib/actions/module-users");
      const uRes = await fetchModuleScopedUsersAction("AMC");
      if (uRes.success) {
        setUsers(uRes.users.filter((u) => !assignedUserIds.includes(u.id)));
      }
    } catch (e) {
      console.error(e);
    } finally {
      setLoading(false);
    }
  };

  const handleAllocate = async (userId: string) => {
    if (allocations.length >= totalLicenses && totalLicenses > 0) {
      toast.warning("No more licenses available to allocate. Please log a Transaction to add more licenses first.");
      return;
    }
    
    setProcessingId(userId);
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) return;

      const res = await saveAMCEntity("amc_license_allocations", {
        amc_id: amcId,
        user_id: userId,
        allocated_by: user.id
      });
      if (!res.success) throw new Error(res.error);
      
      await fetchData();
      onUpdate();
    } catch (e: any) {
      toast.error("Failed to allocate: " + e.message);
    } finally {
      setProcessingId(null);
    }
  };

  const handleRevoke = async (allocationId: string) => {
    if (!(await confirmAction("Are you sure you want to revoke this license?"))) return;
    
    setProcessingId(allocationId);
    try {
      const res = await saveAMCEntity("amc_license_allocations", { status: 'Revoked', revoked_at: new Date().toISOString() }, allocationId);
      if (!res.success) throw new Error(res.error);
      
      await fetchData();
      onUpdate();
    } catch (e: any) {
      toast.error("Failed to revoke: " + e.message);
    } finally {
      setProcessingId(null);
    }
  };

  const handleTransfer = async (allocationId: string, newUserId: string) => {
    if (!newUserId) {
      setTransferringId(null);
      return;
    }
    
    setProcessingId(allocationId);
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) throw new Error("Not authenticated");

      const revokeRes = await saveAMCEntity("amc_license_allocations", { status: 'Revoked', revoked_at: new Date().toISOString() }, allocationId);
      if (!revokeRes.success) throw new Error(revokeRes.error);

      const assignRes = await saveAMCEntity("amc_license_allocations", {
        amc_id: amcId,
        user_id: newUserId,
        allocated_by: user.id
      });
      if (!assignRes.success) throw new Error(assignRes.error);

      setTransferringId(null);
      await fetchData();
      onUpdate();
    } catch (e: any) {
      toast.error("Failed to transfer: " + e.message);
    } finally {
      setProcessingId(null);
    }
  };

  const filteredUsers = users.filter(u => 
    u.full_name?.toLowerCase().includes(searchQuery.toLowerCase()) || 
    u.email?.toLowerCase().includes(searchQuery.toLowerCase())
  );

  return (
    <div className="space-y-6">
      <div className={`p-4 rounded-lg border flex items-center justify-between bg-accent-soft border-border-active text-theme-icon-secondary`}>
        <div>
          <h4 className="font-semibold">License utilisation</h4>
          </div>
        <div className="text-right">
          <div className="text-2xl font-semibold">{allocations.length} / {totalLicenses > 0 ? totalLicenses : 'Unlimited'}</div>
          <div className="text-xs font-semibold opacity-70">
            Named seats assigned
            {reportedUsedLicenses > allocations.length ? ` (${reportedUsedLicenses} active in contract)` : ""}
          </div>
        </div>
      </div>

      <div className="flex flex-col md:flex-row gap-6 h-[500px]">
        {/* Active Allocations Panel */}
        <AppCard className={`flex-1 flex flex-col theme-card-structural`}>
          <div className={`p-4 border-b font-semibold bg-elevated border-border`}>
            Currently assigned users
          </div>
          <div className="flex-1 overflow-y-auto p-4 space-y-3">
            {loading ? (
              <div className="flex justify-center p-8"><Loader2 className="h-6 w-6 animate-spin text-accent-soft-text" /></div>
            ) : allocations.length === 0 ? (
              <div className="text-center p-8 text-muted italic">No licenses allocated yet.</div>
            ) : (
              allocations.map(a => (
                <div key={a.id} className={`p-3 rounded-lg flex items-center justify-between theme-card-structural`}>
                  <div>
                    <div className="font-semibold text-sm">{a.user_master?.full_name}</div>
                    <div className="text-xs text-muted">{a.user_master?.email}</div>
                    <div className="text-[11px] text-muted mt-1">Allocated: {formatDate(a.allocated_at)}</div>
                  </div>
                  <div className="flex items-center gap-2">
                    {transferringId === a.id ? (
                      <div className="flex items-center gap-2">
                        <select 
                          className={`text-xs p-1.5 rounded theme-card-structural`}
                          onChange={(e) => handleTransfer(a.id, e.target.value)}
                        >
                          <option value="">Select user…</option>
                          {users.map(u => (
                            <option key={u.id} value={u.id}>{u.full_name}</option>
                          ))}
                        </select>
                        <AppButton variant="ghost" size="sm" onClick={() => setTransferringId(null)} className="text-muted hover:text-subtle">Cancel</AppButton>
                      </div>
                    ) : (
                      <>
                        <AppButton 
                          variant="ghost" 
                          size="sm" 
                          onClick={() => setTransferringId(a.id)}
                          disabled={processingId === a.id}
                          className="text-accent-soft-text hover:bg-surface-hover"
                        >
                          Transfer
                        </AppButton>
                        <AppButton 
                          variant="ghost" 
                          size="sm" 
                          onClick={() => handleRevoke(a.id)}
                          disabled={processingId === a.id}
                          className="text-danger-text hover:bg-danger-soft"
                        >
                          {processingId === a.id ? <Loader2 className="h-4 w-4 animate-spin" /> : "Revoke"}
                        </AppButton>
                      </>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>
        </AppCard>

        {/* Unassigned Users Panel */}
        <AppCard className={`flex-1 flex flex-col theme-card-structural`}>
          <div className={`p-4 border-b bg-elevated border-border`}>
            <div className="relative">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted" />
              <input 
                type="text" 
                placeholder="Search users to allocate…" 
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className={`w-full h-10 pl-9 pr-4 rounded-lg text-sm outline-none focus:ring-2 focus:ring-ring transition-all theme-card-structural text-foreground`}
              />
            </div>
          </div>
          <div className="flex-1 overflow-y-auto p-4 space-y-3">
            {loading ? (
              <div className="flex justify-center p-8"><Loader2 className="h-6 w-6 animate-spin text-accent-soft-text" /></div>
            ) : filteredUsers.length === 0 ? (
              <div className="text-center p-8 text-muted italic">No unassigned users found.</div>
            ) : (
              filteredUsers.map(u => (
                <div key={u.id} className={`p-3 rounded-lg flex items-center justify-between theme-card-structural hover:border-border-active transition-colors`}>
                  <div>
                    <div className="font-semibold text-sm">{u.full_name}</div>
                    <div className="text-xs text-muted">{u.email}</div>
                  </div>
                  <AppButton 
                    variant="primary" 
                    size="sm" 
                    onClick={() => handleAllocate(u.id)}
                    disabled={processingId === u.id || (allocations.length >= totalLicenses && totalLicenses > 0)}
                  >
                    {processingId === u.id ? <Loader2 className="h-4 w-4 animate-spin" /> : "Allocate"}
                  </AppButton>
                </div>
              ))
            )}
          </div>
        </AppCard>
      </div>
    </div>
  );
}
