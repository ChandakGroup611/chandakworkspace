/** Escalations: a person asks L1 or L2 for help on a milestone or a stage. Rules and types shared by server and screens. */

export type EscalationLevel = "L1" | "L2";
export type EscalationStatus = "Open" | "Resolved" | "Withdrawn";

export const ESCALATION_TEXT_MAX = 1000;

export interface EscalationReply {
  by: string;
  by_name: string;
  at: string;
  text: string;
}

export interface EscalationRow {
  id: string;
  case_id: string;
  stage_id: string | null;
  case_no: string;
  case_title: string;
  stage_name: string | null;
  project_name: string;
  level: EscalationLevel;
  help_text: string;
  /** Officer named on a milestone escalation, with designation and authority. */
  authority_person: string | null;
  raised_by: string;
  raised_by_name: string;
  assigned_to: string;
  assigned_to_name: string;
  status: EscalationStatus;
  replies: EscalationReply[];
  closed_by_name: string | null;
  closed_at: string | null;
  created_at: string;
  can_reply: boolean;
  can_resolve: boolean;
  can_withdraw: boolean;
}

/** Open escalations of one timeline line, by the line's id (a milestone or a stage). */
export type EscalationMarks = Record<string, EscalationLevel[]>;

export interface EscalationParties {
  raised_by: string;
  assigned_to: string;
  status: EscalationStatus;
}

/** What a person may do. Nobody resolves the escalation they raised; they withdraw it instead. */
export function escalationRights(e: EscalationParties, userId: string, isManager: boolean) {
  const open = e.status === "Open";
  const raisedIt = e.raised_by === userId;
  const answers = !raisedIt && (e.assigned_to === userId || isManager);
  return { can_reply: open && (raisedIt || answers), can_resolve: open && answers, can_withdraw: open && raisedIt };
}

/** Who reads the text: both people on it, the line's owners, and those who manage Liaison. Everyone else sees only the mark. */
export function canReadEscalation(e: EscalationParties, ownerIds: (string | null | undefined)[], userId: string, isManager: boolean): boolean {
  return isManager || e.raised_by === userId || e.assigned_to === userId || ownerIds.includes(userId);
}

export function escalationMarks(rows: { case_id: string; stage_id: string | null; level: EscalationLevel }[]): EscalationMarks {
  const out: EscalationMarks = {};
  for (const r of rows) {
    const id = r.stage_id || r.case_id;
    out[id] = Array.from(new Set([...(out[id] || []), r.level])).sort();
  }
  return out;
}

export const escalatedLabel = (levels: EscalationLevel[]) => `Escalated to ${levels.join(" and ")}`;

/** Opens the Timeline with this milestone's or stage's escalation. */
export const escalationLink = (lineId: string) => `/liaison/timeline?escalate=${encodeURIComponent(lineId)}`;
