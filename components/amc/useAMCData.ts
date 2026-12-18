"use client";

/**
 * Shared data for every AMC page (dashboard, contracts, subscriptions, record pages).
 * Reads through authenticated /api/amc so RLS & soft-delete filtering are consistent.
 */
import { useCallback, useEffect, useState } from "react";
import { toast } from "react-toastify";
import { fetchAMCData } from "@/lib/actions/amc-client";

export function useAMCData() {
  const [records, setRecords] = useState<any[]>([]);
  const [vendors, setVendors] = useState<any[]>([]);
  const [departments, setDepartments] = useState<any[]>([]);
  const [users, setUsers] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  const fetchRecords = useCallback(async () => {
    setLoading(true);
    try {
      const data = await fetchAMCData();
      if (!data?.success) throw new Error(data?.error || "Failed to load AMC records");
      setRecords(data.records || []);
      if (Array.isArray(data.vendors)) setVendors(data.vendors);
      if (Array.isArray(data.departments)) setDepartments(data.departments);
      if (Array.isArray(data.users)) setUsers(data.users);
    } catch (err: any) {
      console.error("Error loading contracts:", err);
      toast.error("Failed to load contracts: " + (err.message || "Network error"));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchRecords();
  }, [fetchRecords]);

  return { records, vendors, departments, users, loading, fetchRecords };
}

/** URL of a record page. Subscriptions and AMC contracts live under their own sections. */
export function amcRecordHref(record: { id: string; contract_type?: string | null }, suffix = "") {
  const base = record.contract_type === "Subscription" ? "/amc/subscriptions" : "/amc/contracts";
  return `${base}/${record.id}${suffix}`;
}
