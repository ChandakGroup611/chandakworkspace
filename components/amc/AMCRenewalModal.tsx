"use client";
import { toast } from 'react-toastify';

import React, { useState } from "react";
import { AppCard } from "@/components/ui/AppCard";
import { AppButton } from "@/components/ui/AppButton";
import { AppInput } from "@/components/ui/AppInput";
import { X, Calendar, DollarSign, FileText, Loader2 } from "lucide-react";
import { saveAMCEntity } from "@/lib/actions/amc-client";
import { createClient } from "@/utils/supabase/client";
import { useTheme } from "@/components/theme/ThemeProvider";

interface AMCRenewalModalProps {
  amcData: any;
  isLightMode: boolean;
  onClose: () => void;
  onRenewed: () => void;
}

export function AMCRenewalModal({ amcData, isLightMode, onClose, onRenewed }: AMCRenewalModalProps) {
  const supabase = createClient();
  const [loading, setLoading] = useState(false);
  const [purchaseDate, setPurchaseDate] = useState("");
  const [expiryDate, setExpiryDate] = useState("");
  const [cost, setCost] = useState("");
  const [poNumber, setPoNumber] = useState("");

  const handleRenew = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!purchaseDate || !expiryDate || !cost) {
      toast.warning("Please fill in all mandatory fields.");
      return;
    }

    setLoading(true);
    try {
      const { data: { user } } = await supabase.auth.getUser();
      const parsedCost = parseFloat(cost) || 0;
      const renewalPo = poNumber || amcData.po_number;

      // 1. Update old record status to "Renewed"
      const updateRes = await saveAMCEntity("software_amc", { status: 'Renewed' }, amcData.id);
      if (!updateRes.success) throw new Error(updateRes.error);

      // 2. Log canonical renewal audit history into amc_renewals
      const renewalRes = await saveAMCEntity("amc_renewals", {
        amc_id: amcData.id,
        previous_expiry: amcData.expiry_date || null,
        new_expiry: expiryDate,
        renewal_date: purchaseDate,
        renewal_cost: parsedCost,
        po_number: renewalPo || null,
        notes: "Contract rolled over to a new active term.",
        base_currency: amcData.currency || "INR",
        exchange_rate: 1.0,
        base_currency_amount: parsedCost,
        ...(user?.id ? { created_by: user.id } : {}),
      });
      if (!renewalRes.success) throw new Error(renewalRes.error);

      // 3. Create new active contract term based on old record
      const newAmc = {
        ...amcData,
        id: undefined,
        created_at: undefined,
        status: 'Active',
        purchase_date: purchaseDate,
        expiry_date: expiryDate,
        cost: parsedCost,
        po_number: renewalPo,
        used_licenses: 0,
      };

      const insertRes = await saveAMCEntity("software_amc", newAmc);
      if (!insertRes.success) throw new Error(insertRes.error);

      toast.success("Contract renewed. Previous record archived and logged to renewal history.");
      onRenewed();
    } catch (e: any) {
      toast.error("Failed to renew: " + e.message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[var(--z-modal)] flex items-center justify-center p-4">
      <button 
        type="button" 
        aria-label="Close modal overlay" 
        className="absolute inset-0 bg-[var(--overlay)] w-full h-full border-none cursor-default" 
        onClick={onClose} 
      />
      <AppCard className={`relative w-full max-w-lg animate-in fade-in zoom-in-95 duration-200 bg-surface`}>
        
        <div className={`flex items-center justify-between p-6 border-b border-border`}>
          <div>
            <h3 className="text-xl font-semibold text-accent-soft-text">Renew subscription</h3>
            <p className="text-sm text-muted mt-1">
              {amcData.software_name} - {amcData.provider_name}
            </p>
          </div>
          <AppButton 
            variant="ghost" 
            aria-label="Close renewal modal"
            onClick={onClose} 
            className="p-2 text-muted hover:text-danger-text hover:bg-danger-soft rounded-full transition-colors"
          >
            <X className="h-5 w-5" />
          </AppButton>
        </div>

        <form onSubmit={handleRenew} className="p-6 space-y-6">
          <div className="p-4 rounded-lg border bg-warning-soft border-warning-border text-warning-text">
            <p className="text-sm">
              Renewing will archive the current active contract as <strong>"Renewed"</strong> and create a fresh <strong>"Active"</strong> record with the new dates and financials.
            </p>
          </div>

          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-1">
                <label className="text-xs font-medium text-muted block mb-1">New purchase date *</label>
                <AppInput type="date" value={purchaseDate} onChange={(e) => setPurchaseDate(e.target.value)} required />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-medium text-muted block mb-1">New expiry date *</label>
                <AppInput type="date" value={expiryDate} onChange={(e) => setExpiryDate(e.target.value)} required />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-1">
                <label className="text-xs font-medium text-muted block mb-1">Renewal cost ({amcData.currency || 'INR'}) *</label>
                <AppInput type="number" step="0.01" value={cost} onChange={(e) => setCost(e.target.value)} required placeholder="e.g., 5000" />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-medium text-muted block mb-1">New PO number</label>
                <AppInput value={poNumber} onChange={(e) => setPoNumber(e.target.value)} placeholder="Optional" />
              </div>
            </div>
          </div>

          <div className="flex justify-end gap-3 pt-4 border-t border-border mt-6">
            <AppButton type="button" variant="outline" onClick={onClose} disabled={loading}>Discard</AppButton>
            <AppButton type="submit" variant="primary" disabled={loading} leftIcon={loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Calendar className="h-4 w-4" />}>
              Confirm renewal
            </AppButton>
          </div>
        </form>

      </AppCard>
    </div>
  );
}
