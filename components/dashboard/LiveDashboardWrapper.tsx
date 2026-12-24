"use client";

import React, { useState, useEffect } from "react";
import { useSearchParams } from "next/navigation";
import DashboardCommandCenter from "./DashboardCommandCenter";
import { useQuery } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";

interface LiveDashboardWrapperProps {
  initialMetrics?: any[];
  initialKpis?: any;
  initialMeta?: any;
  dbError?: string | null;
}

export default function LiveDashboardWrapper({ initialMetrics, initialKpis, initialMeta, dbError }: LiveDashboardWrapperProps) {
  const searchParams = useSearchParams();
  const isOverviewActive = searchParams.get("view") === "overview";
  const hasInitialData = Boolean(initialMetrics && initialMetrics.length > 0);

  const forceFreshRef = React.useRef(false);
  // Only fetch Overview metrics when Overview is actually open (default landing is My Portfolio).
  // Eliminates the blocking double-waterfall after login.
  const { data, isFetching, refetch } = useQuery({
    queryKey: ["dashboard", "metrics"],
    queryFn: async () => {
      const fresh = forceFreshRef.current;
      forceFreshRef.current = false;
      // Bypass Next.js serial Server Action queue via dedicated GET route
      const res = await fetch(fresh ? "/api/dashboard/overview?fresh=1" : "/api/dashboard/overview", {
        method: "GET",
        credentials: "same-origin",
        cache: "no-store",
      });
      const result = await res.json();
      if (!res.ok || result.error) throw new Error(result.error || `HTTP ${res.status}`);
      return result;
    },
    initialData: (hasInitialData ? { data: initialMetrics, kpis: initialKpis, meta: initialMeta } : undefined) as any,
    enabled: isOverviewActive,
    refetchInterval: isOverviewActive ? 120000 : false,
    refetchOnWindowFocus: false,
    refetchIntervalInBackground: false,
    staleTime: 60000,
  });

  const metrics = data?.data || (hasInitialData ? initialMetrics : []);
  const kpis = data?.kpis || initialKpis;
  const meta = data?.meta || initialMeta;

  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);

  const refreshComponent = (
    <button
      type="button"
      onClick={() => {
        if (isOverviewActive) {
          forceFreshRef.current = true;
          refetch();
        }
      }}
      disabled={isFetching}
      title="Click to refresh live metrics"
      className="flex items-center gap-2 px-2.5 py-1 theme-card-structural rounded-full hover:opacity-80 transition-all cursor-pointer select-none border border-border/40"
    >
      {isFetching ? (
        <Loader2 className="w-3 h-3 animate-spin text-accent-soft-text" />
      ) : (
        <div className="w-2 h-2 rounded-full bg-success animate-pulse" />
      )}
      <span className="text-[11px] text-muted font-medium tracking-wider">
        {isFetching ? "SYNCING" : "LIVE"}
      </span>
    </button>
  );

  // Never block My Portfolio rendering behind Overview's query.
  if (!mounted) return null;

  return (
    <div className="relative w-full">
      <div className={isFetching ? "opacity-95 transition-opacity" : "opacity-100 transition-opacity"}>
        <DashboardCommandCenter
          metrics={metrics || []}
          kpis={kpis}
          meta={meta}
          dbError={dbError}
          refreshComponent={refreshComponent}
        />
      </div>
    </div>
  );
}
