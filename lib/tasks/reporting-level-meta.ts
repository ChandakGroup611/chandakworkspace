/** Client-safe reporting level types, constants, and approval routing helper. */

export type ReportingLevel = "L1" | "L2" | "L3" | "L4";

export const REPORTING_LEVEL_OPTIONS: Array<{
  value: ReportingLevel;
  label: string;
  shortLabel: string;
  hint: string;
}> = [
  {
    value: "L1",
    label: "Level 1 — Executive / Staff",
    shortLabel: "L1 · Staff",
    hint: "TL tier -> Level 1 Manager; Manager tier -> Level 2 Manager / Head",
  },
  {
    value: "L2",
    label: "Level 2 — Team Lead",
    shortLabel: "L2 · TL",
    hint: "TL tier self-approved; Manager tier -> Level 2 Manager / Head",
  },
  {
    value: "L3",
    label: "Level 3 — Manager / HOD",
    shortLabel: "L3 · Manager",
    hint: "Routes only to Level 3 Management approver when configured",
  },
  {
    value: "L4",
    label: "Level 4 — Management / Director",
    shortLabel: "L4 · Management",
    hint: "Top-level reporting authority (auto-approved unless L3 approver set)",
  },
];

export interface ReportingLeader {
  id: string;
  full_name: string;
}

export interface UserReportingChain {
  reportingLevel: ReportingLevel;
  tlUser: ReportingLeader | null;
  headUser: ReportingLeader | null;
  execUser: ReportingLeader | null;
  wsOwnerUser: ReportingLeader | null;
}

export function normalizeReportingLevel(val: unknown): ReportingLevel {
  const s = String(val || "L1").trim().toUpperCase();
  if (s === "L2" || s === "L3" || s === "L4") return s;
  return "L1";
}

/** Picks the approver for an extension tier given the requester's Reporting Level and chain. */
export function pickApproverForTier(
  tier: "SELF" | "TL" | "MANAGER",
  chain: UserReportingChain,
  requesterId?: string | null
): { approver: ReportingLeader | null; requiresApproval: boolean } {
  if (tier === "SELF") return { approver: null, requiresApproval: false };

  let chosen: ReportingLeader | null = null;
  if (chain.reportingLevel === "L4") {
    chosen = tier === "MANAGER" ? chain.execUser : null;
  } else if (chain.reportingLevel === "L3") {
    chosen = tier === "MANAGER" ? (chain.execUser || chain.headUser) : null;
  } else if (chain.reportingLevel === "L2") {
    chosen = tier === "TL" ? null : (chain.headUser || chain.execUser || chain.tlUser);
  } else {
    chosen = tier === "TL" ? (chain.tlUser || chain.headUser) : (chain.headUser || chain.execUser || chain.tlUser);
  }

  if (!chosen) return { approver: null, requiresApproval: false };
  if (requesterId && chosen.id === requesterId) return { approver: chosen, requiresApproval: false };
  return { approver: chosen, requiresApproval: true };
}
