import type { CommandCenterData } from "@/lib/actions/liaison-command-center";
import { formatTenantDate } from "@/lib/utils/date-utils";
import { APP_THEME as T, APP_TONES as TONE, safeFileName, type ExportCell, type ExportDoc, type ExportSection } from "@/lib/liaison/export/doc";

const bar = (pct: number, color: string): ExportCell => ({ bars: pct > 0 ? [{ from: 0, to: Math.max(2, Math.min(100, pct)), color }] : [] });
const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;
const tag = (text: string, tone: string): ExportCell => [{ text, bold: true, color: TONE[tone] || T.soft }];

/** The Dashboard as a file: the same numbers, charts and tables in the same order, two side by side. */
export function dashboardDoc(v: CommandCenterData): ExportDoc {
  const { kpis: k, scope, appliedFilters: f, filterOptions: o } = v;
  const name = (list: { id: string; name: string }[], id: string) => list.find((x) => x.id === id)?.name || "";
  const project = name(o.projects, f.project);
  const max = (list: number[]) => Math.max(1, ...list);
  const maxAuth = max(v.authorityAging.map((a) => a.openCount));
  const maxDrift = max(v.driftTrend.map((a) => a.days));
  const maxLog = max(v.complianceTrend.map((a) => a.count));
  const chart = (title: string, note: string, head: [string, string], rows: ExportSection["rows"], empty: string): ExportSection => ({
    title,
    note: note || undefined,
    half: true,
    columns: [{ header: head[0], width: 34 }, { header: head[1], width: 26 }, { header: "Chart", width: 40 }],
    rows,
    empty,
  });

  return {
    fileName: safeFileName(["liaison-dashboard", project, v.today]),
    title: "Liaison command center",
    lines: [
      [`Project: ${project || "All active projects"}`, `Owner: ${name(o.owners, f.owner) || "All owners"}`, `Authority: ${name(o.authorities, f.authority) || "All authorities"}`].join("   "),
      f.days === 365 ? "Last 12 months" : `Last ${f.days} days`,
    ],
    footer: `Liaison Tracker, data as of ${formatTenantDate(v.today)}`,
    theme: T,
    cards: [
      { value: String(k.activeMilestones), label: "Active milestones", detail: `${k.parentMilestones} parent, ${k.subMilestones} sub, ${plural(k.totalStages, "stage")}` },
      { value: String(k.behindPlan), label: "Behind plan", detail: `${k.behindCritical} critical (more than 7 days), ${k.behindMinor} minor`, late: k.behindPlan > 0 },
      { value: String(k.pendingApprovals), label: "Pending approvals", detail: `${k.pendingBatchCount} batch, ${k.pendingMilestoneCount} new, ${k.pendingWorkflowCount} workflow` },
      { value: String(k.escalationsCount), label: "Escalations (L1 to L2)", detail: "Approved at L1, waiting for L2" },
      { value: k.avgTurnaroundDays === null ? "—" : `${k.avgTurnaroundDays}d`, label: "Avg approval turnaround", detail: "Target: 2 working days or less" },
      { value: k.maxDriftDays > 0 ? `+${k.maxDriftDays}d` : "0d", label: "Version drift (v1 to current)", detail: "Max schedule shift across chain" },
      { value: String(k.withAuthorityCount), label: "With an authority", detail: "Open stages and letters awaiting reply" },
      { value: `${k.dailyCompliancePct}%`, label: "Today log compliance", detail: `${k.activeUsersLoggedToday} of ${k.activeUsersTotal} active logged` },
    ],
    sections: [
      {
        columns: [{ header: "My role", width: 18 }, { header: "Approval thresholds", width: 32 }, { header: "My escalation chain", width: 34 }, { header: "Pending on me", width: 16 }],
        rows: [
          {
            cells: [
              v.user.roleName,
              `Self up to ${scope.selfMaxDays}d, L1 up to ${scope.managerMaxDays}d, then L2`,
              `L1: ${scope.l1Name || "Liaison Manager"}, L2: ${scope.l2Name || "Management"}`,
              plural(scope.pendingOnMeCount, "item"),
            ],
          },
        ],
        empty: "",
      },
      chart("Milestone status distribution", "", ["Status", "Milestones"], v.statusBreakdown.map((s) => ({ cells: [s.label, `${s.count} (${s.pct}%)`, bar(s.count > 0 ? s.pct : 0, TONE[s.tone] || T.accent)] })), "No milestones."),
      chart(
        "Authority bottleneck aging",
        "Average wait days",
        ["Authority", "Open"],
        v.authorityAging.map((a) => ({ cells: [a.name, `${a.openCount} open, avg ${a.avgWaitDays}d`, bar((a.openCount / maxAuth) * 100, a.overdueCount > 0 ? TONE.danger : T.accent)] })),
        "No authorities configured yet."
      ),
      chart("Version drift trend (6 weeks)", "Most days added", ["Week", "Days"], v.driftTrend.map((b) => ({ cells: [b.label, b.days > 0 ? `+${b.days}d` : "0d", bar((b.days / maxDrift) * 100, b.isCurrent ? TONE.warning : TONE.quiet)] })), "No data."),
      chart("Daily activity trend (last 7 days)", "Logged entries", ["Day", "Entries"], v.complianceTrend.map((b) => ({ cells: [b.label, String(b.count), bar((b.count / maxLog) * 100, b.isToday ? T.accent : TONE.success)] })), "No data."),
      {
        title: "Escalations & approval queue",
        half: true,
        columns: [{ header: "Ref", width: 20 }, { header: "Item", width: 42 }, { header: "Routing", width: 20 }, { header: "Impact", width: 18 }],
        rows: v.approvalQueue.slice(0, 6).map((q) => ({ cells: [q.ref, [{ text: q.title, bold: true }, { text: q.subtitle, small: true, color: T.soft }], tag(q.routing, q.tone), tag(q.impactLabel, "warning")] })),
        empty: "No pending approvals or escalations right now.",
      },
      {
        title: "Upcoming deadlines & holiday risks",
        half: true,
        columns: [{ header: "Date", width: 20 }, { header: "Milestone / Holiday", width: 56 }, { header: "Check", width: 24 }],
        rows: v.upcomingDeadlines.slice(0, 6).map((u) => ({ cells: [formatTenantDate(u.date), [{ text: u.label, bold: true }, { text: u.sublabel, small: true, color: T.soft }], tag(u.riskLabel, u.tone)] })),
        empty: "No upcoming deadlines or holidays in the next 14 days.",
      },
      {
        title: "Project health & version drift",
        half: true,
        columns: [{ header: "Project", width: 28 }, { header: "Milestones", width: 17 }, { header: "Progress", width: 14 }, { header: "", width: 18 }, { header: "Pending", width: 12 }, { header: "Drift", width: 16 }],
        rows: v.projectHealth.map((p) => ({
          cells: [
            [{ text: p.name, bold: true }],
            `${p.openMilestones}${p.subMilestones > 0 ? ` (${p.subMilestones} sub)` : ""}`,
            `${p.progressPct}%`,
            bar(p.progressPct, T.accent),
            String(p.pendingApprovals),
            `v${p.currentVersionNo}${p.maxDriftDays > 0 ? ` (+${p.maxDriftDays}d)` : ""}`,
          ],
        })),
        empty: "No active projects.",
      },
      {
        title: "Team workload & compliance",
        half: true,
        columns: [{ header: "User", width: 36 }, { header: "Milestones", width: 17 }, { header: "On approver", width: 18 }, { header: "7d logs", width: 13 }, { header: "Today", width: 16 }],
        rows: v.teamWorkload.slice(0, 8).map((u) => ({
          cells: [[{ text: u.name, bold: true }, { text: `L1: ${u.l1ManagerName}`, small: true, color: T.soft }], String(u.milestonesOwned), String(u.pendingOnApprover), String(u.logsLast7d), tag(u.compliantToday ? "Logged" : "Pending", u.compliantToday ? "success" : "warning")],
        })),
        empty: "No people.",
      },
    ],
  };
}
