import React from "react";
import { MeetHeader } from "@/components/meet/MeetHeader";
import MeetAdminClient from "./MeetAdminClient";
import { getMeetingMasters, getMeetSettings, getMeetRoleMatrix, getMeetPolicySettings } from "@/lib/actions/meet/masters";
import { getSLAPolicies, getSLAInstances, getAlertRules, getNotificationTemplates } from "@/lib/actions/meet/sla";

import { requireMeet } from "@/lib/permissions/meet";
import { readMeetProjects } from "@/lib/utils/meet-projects";
import { graceMinutes } from "@/lib/utils/meet-attendance";
import AttendanceRulesCard from "@/components/meet/AttendanceRulesCard";
import MeetMailServerCard from "@/components/meet/MeetMailServerCard";
import { getMeetSmtpForm } from "@/lib/actions/meet/mail-server";
import { ShieldAlert, KeyRound, ArrowRight } from "lucide-react";
import Link from "next/link";
import { AppButton } from "@/components/ui/AppButton";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Settings · Chandak Meet",
  description: "Roles & permissions, meeting policies, alerts & SLA engine, custom templates, rooms, and masters.",
};

export default async function MeetAdminPage({ searchParams }: { searchParams: Promise<{ section?: string }> }) {
  const { section } = await searchParams;
  const isAzure = section === "teams" || section === "integrations";
  try {
    await requireMeet("MEET_ADMIN", { requireAdmin: true });
  } catch (err: any) {
    return (
      <div className="min-h-[60vh] flex flex-col items-center justify-center p-6 text-center space-y-4">
        <div className="h-14 w-14 rounded-2xl bg-danger/10 text-danger flex items-center justify-center ring-8 ring-danger/5">
          <ShieldAlert className="h-7 w-7" />
        </div>
        <div className="space-y-1.5 max-w-md">
          <h2 className="text-xl font-bold text-heading">Meet Administration Restricted</h2>
          <p className="text-sm text-muted">
            You do not have administrative privileges (MEET_ADMIN) to manage Meet module policies, SLA rules, templates, and room masters.
          </p>
        </div>
        <Link href="/meet">
          <AppButton variant="primary" size="md">
            Return to Meet Overview
          </AppButton>
        </Link>
      </div>
    );
  }

  const [masters, settings, roleMatrix, policySettings, slaPolicies, slaInstances, alertRules, templates, projects] = await Promise.all([
    getMeetingMasters(),
    getMeetSettings(),
    getMeetRoleMatrix(),
    getMeetPolicySettings(),
    getSLAPolicies(),
    getSLAInstances(),
    getAlertRules(),
    getNotificationTemplates(),
    readMeetProjects(),
  ]);

  return (
    <div className="space-y-6">
      <MeetHeader
        title={isAzure ? "Microsoft configuration moved" : "Settings"}
        description={section ? "Chandak Meet settings. Other sections are under Settings in the menu on the left." : "Pick a section under Settings in the menu on the left."}
        breadcrumbs={[{ label: "Settings" }]}
      />

      {isAzure ? (
        <section className="theme-card-structural p-6 space-y-3">
          <div className="flex items-start gap-3">
            <div className="p-2.5 rounded-lg bg-accent-soft text-accent-soft-text shrink-0">
              <KeyRound className="h-5 w-5" />
            </div>
            <div className="space-y-1">
              <h2 className="text-[15px] font-semibold text-heading">
                Microsoft &amp; Azure configuration now lives in Central System Settings
              </h2>
              <p className="text-[13px] text-muted max-w-2xl">
                Microsoft Tenant ID, Client ID, Client Secret, Graph profile sync, and Teams integration are now managed centrally under <strong>System Base &rarr; Settings &rarr; Microsoft &amp; identity</strong>.
              </p>
            </div>
          </div>
          <div>
            <Link href="/settings/identity">
              <AppButton variant="primary" size="sm" rightIcon={<ArrowRight className="h-4 w-4" />}>
                Open Microsoft &amp; Identity Settings
              </AppButton>
            </Link>
          </div>
        </section>
      ) : (
        <MeetAdminClient
          initialMasters={masters}
          initialSettings={settings}
          initialPolicySettings={policySettings}
          initialRoleMatrix={roleMatrix}
          initialSLAPolicies={slaPolicies}
          initialSLAInstances={slaInstances}
          initialAlertRules={alertRules}
          initialTemplates={templates}
          initialProjects={projects}
          section={section}
        />
      )}
      {(!section || section === "policies") && <AttendanceRulesCard grace={await graceMinutes()} />}
      {section === "email" && <MeetMailServerCard initial={await getMeetSmtpForm()} />}
    </div>
  );
}
