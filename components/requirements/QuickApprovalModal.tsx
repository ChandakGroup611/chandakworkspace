"use client";
import ChandakLoader from "@/components/ui/ChandakLoader";
import { toast } from 'react-toastify';

import React, { useState } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { AppButton } from "@/components/ui/AppButton";
import { CheckCircle, XCircle, PauseCircle, Loader2 } from "lucide-react";

export function QuickApprovalModal({ 
  reqId, 
  reqTitle,
  currentUserId, 
  onClose, 
  onSuccess 
}: { 
  reqId: string;
  reqTitle: string;
  currentUserId: string;
  onClose: () => void;
  onSuccess: () => void;
}) {
  const [remarks, setRemarks] = useState("");
  const [saving, setSaving] = useState(false);
  const [reqDetails, setReqDetails] = useState<any>(null);
  const [loading, setLoading] = useState(true);

  React.useEffect(() => {
    const fetchDetails = async () => {
      try {
        const { fetchRequirement } = await import("@/lib/actions/requirements");
        const data = await fetchRequirement(reqId);
        setReqDetails(data);
      } catch (err) {
        console.error("Failed to load requirement details", err);
      } finally {
        setLoading(false);
      }
    };
    fetchDetails();
  }, [reqId]);

  const submit = async (action: 'Approve' | 'Reject' | 'Hold') => {
    if (!remarks.trim()) {
      toast.warning("Remarks are mandatory for approval actions.");
      return;
    }
    setSaving(true);
    try {
      const { processApprovalAction } = await import("@/lib/actions/requirements");
      const res: any = await processApprovalAction(reqId, action, remarks, currentUserId);
      if (res?.error) throw new Error(res.error);
      const actionLabel = action === 'Approve' ? 'approved' : action === 'Reject' ? 'rejected' : 'placed on hold';
      toast.success(`Requirement ${actionLabel} successfully.`);
      onSuccess();
    } catch (err: any) {
      toast.error(err.message || "Failed to process approval");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={true} onOpenChange={onClose}>
      <DialogContent className="sm:max-w-[800px] max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Requirement Approval: {reqTitle}</DialogTitle>
        </DialogHeader>
        
        {loading ? (
          <div className="flex justify-center py-8">
            <ChandakLoader size="md" />
          </div>
        ) : reqDetails ? (
          <div className="space-y-6 pt-4">
            
            {/* Requirement Details Read-Only View */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-sm border-b pb-4 border-border">
               <div>
                  <span className="theme-label block mb-1">System / module</span>
                  <div className="font-medium text-foreground">{reqDetails.software_system?.name || '-'} / {reqDetails.module?.name || '-'}</div>
               </div>
               <div>
                  <span className="theme-label block mb-1">Priority & stage</span>
                  <div className="font-medium text-warning-text">{reqDetails.priority?.priority_name || '-'} • {reqDetails.current_stage || '-'}</div>
               </div>
               <div className="md:col-span-2">
                  <span className="theme-label block mb-1">Scope</span>
                  <div className="bg-elevated p-3 rounded-md text-foreground">{reqDetails.scope || '-'}</div>
               </div>
               <div className="md:col-span-2">
                  <span className="theme-label block mb-1">Objective</span>
                  <div className="bg-elevated p-3 rounded-md text-foreground whitespace-pre-wrap">{reqDetails.objective || '-'}</div>
               </div>
            </div>

            {/* Approval Action Form */}
            <div>
              <label className="theme-label block mb-2">
                Mandatory remarks *
              </label>
              <textarea
                value={remarks}
                onChange={(e) => setRemarks(e.target.value)}
                className="w-full text-sm p-3 border border-border rounded-md bg-elevated text-foreground placeholder:text-muted focus:ring-1 focus:ring-theme-btn-primary focus:border-theme-btn-primary min-h-[100px] outline-none"
                rows={3}
                placeholder="Enter your approval, rejection, or hold remarks here…"
              />
            </div>
            <div className="flex flex-wrap gap-2 justify-end pt-2 border-t border-border">
              <AppButton type="button" variant="secondary" onClick={() => submit('Hold')} isLoading={saving} leftIcon={<PauseCircle className="h-4 w-4"/>}>Hold</AppButton>
              <AppButton type="button" variant="destructive" onClick={() => submit('Reject')} isLoading={saving} leftIcon={<XCircle className="h-4 w-4"/>}>Reject</AppButton>
              <AppButton type="button" variant="primary" onClick={() => submit('Approve')} isLoading={saving} leftIcon={<CheckCircle className="h-4 w-4"/>}>Approve</AppButton>
            </div>
          </div>
        ) : (
          <div className="py-4 text-center text-danger">Failed to load requirement details.</div>
        )}
      </DialogContent>
    </Dialog>
  );
}
