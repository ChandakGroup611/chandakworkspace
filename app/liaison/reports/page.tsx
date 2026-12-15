import React from "react";
import { PageHeader } from "@/components/layout/PageHeader";
import { ErrorState } from "@/components/ui/feedback/States";
import { ReportsClient } from "@/components/liaison/ReportsClient";
import Link from "next/link";
import { Mail } from "lucide-react";
import { getLiaisonContext, getLiaisonReports } from "@/lib/actions/liaison";

export const dynamic = "force-dynamic";
export const metadata = { title: "Liaison reports · Chandak Workspace" };

export default async function LiaisonReportsPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const [{ tab }, res, ctx] = await Promise.all([searchParams, getLiaisonReports(), getLiaisonContext()]);
  const canSchedule = ctx.success && (ctx.data.permissions.includes("LIAISON_REPORT_SCHEDULE") || ctx.data.permissions.includes("LIAISON_MANAGE"));
  if (!res.success) return <ErrorState message={res.error} />;
  return (
    <div className="w-full space-y-3 pb-6">
      <PageHeader title="Reports" description="Stage delays, letters, payments, visits, risks and timelines." breadcrumbs={[{ label: "Liaison", href: "/liaison" }, { label: "Reports" }]}
        actions={
          canSchedule ? (
            <Link href="/liaison/reports/schedules" className="inline-flex min-h-[40px] items-center gap-2 rounded-md border border-border bg-surface px-3 text-[13.5px] font-medium text-foreground hover:bg-surface-hover">
              <Mail className="h-4 w-4" /> Email reports
            </Link>
          ) : undefined
        }
      />
      <ReportsClient data={res.data} initialTab={tab} />
    </div>
  );
}
