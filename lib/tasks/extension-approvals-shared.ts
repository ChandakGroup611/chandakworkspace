export type ExtensionEntityType = "TASK" | "TICKET" | "REQUIREMENT";
export type GlobalExtensionModule = ExtensionEntityType | "LIAISON";

export interface ExtensionRequestItem {
  id: string;
  source: "UNIFIED" | "LIAISON";
  entity_type: GlobalExtensionModule;
  entity_id: string;
  entity_code: string;
  entity_title: string;
  entity_subtitle?: string | null;
  entity_href: string;
  requested_by: string;
  requester_name: string;
  approver_id: string | null;
  approver_name: string | null;
  decided_by: string | null;
  decider_name: string | null;
  approval_tier: string;
  original_end_date: string | null;
  current_end_date: string | null;
  requested_end_date: string;
  approved_end_date: string | null;
  date_modified_by_approver: boolean;
  extension_days: number;
  reason: string | null;
  decision_note: string | null;
  status: "Pending" | "Approved" | "Rejected" | "Cancelled";
  decided_at: string | null;
  created_at: string;
  can_decide: boolean;
  is_stage_boundary?: boolean;
  requested_start_date?: string | null;
  step_label?: string | null;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export function formatExtDate(ymd: string | null | undefined): string {
  if (!ymd) return "—";
  const m = String(ymd).trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return String(ymd);
  const mon = MONTHS[Number(m[2]) - 1] || m[2];
  return `${m[3]} ${mon} ${m[1]}`;
}

export function diffExtDays(fromYmd: string | null | undefined, toYmd: string | null | undefined): number {
  if (!fromYmd || !toYmd) return 0;
  const fm = String(fromYmd).trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
  const tm = String(toYmd).trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!fm || !tm) return 0;
  const fMs = Date.UTC(Number(fm[1]), Number(fm[2]) - 1, Number(fm[3]));
  const tMs = Date.UTC(Number(tm[1]), Number(tm[2]) - 1, Number(tm[3]));
  return Math.round((tMs - fMs) / 86400000);
}
