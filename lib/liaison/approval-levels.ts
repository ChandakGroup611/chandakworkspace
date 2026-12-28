/**
 * Who approves at L1 and L2 (pure rules; approval-chain.ts loads the data).
 * L1 is the requester's manager and L2 their level-2 manager, from Users.
 */
export interface LevelApprover {
  /** null: nobody but the requester can approve at this level. */
  id: string | null;
  /** True when the manager set in Users is missing or cannot approve in Liaison, so someone else stands in. */
  standIn: boolean;
}

export interface ApprovalLevels {
  l1: LevelApprover;
  l2: LevelApprover;
}

export function pickApprovalLevels(input: {
  requesterId: string;
  chain: { l1Id: string | null; l2Id: string | null; l3Id: string | null };
  /** People with Liaison access to the project and the tick this approval needs. */
  canApprove: ReadonlySet<string>;
  /** Liaison managers and Management, in the order they stand in. */
  managers: string[];
  management: string[];
}): ApprovalLevels {
  const { requesterId, chain, canApprove } = input;
  const usable = (id: string | null | undefined): id is string => !!id && id !== requesterId && canApprove.has(id);
  const management = input.management.filter(usable);

  const l1: LevelApprover = usable(chain.l1Id)
    ? { id: chain.l1Id, standIn: false }
    : { id: input.managers.find(usable) || management[0] || null, standIn: true };

  let l2: LevelApprover;
  if (usable(chain.l2Id)) l2 = { id: chain.l2Id, standIn: false };
  else if (usable(chain.l3Id)) l2 = { id: chain.l3Id, standIn: true };
  // Management already decides at L1: the same person covers both levels.
  else if (l1.id && management.includes(l1.id)) l2 = { id: l1.id, standIn: true };
  else l2 = { id: management[0] || null, standIn: true };
  return { l1, l2 };
}

/** Joins neighbouring steps that land on the same person, so nobody approves one request twice. */
export function mergeSameApprover<T extends { seq: number; step_label: string; approver_id: string | null }>(steps: T[]): T[] {
  const out: T[] = [];
  for (const s of steps) {
    const prev = out[out.length - 1];
    // The later step is kept, because it carries the higher level.
    if (prev && prev.approver_id && prev.approver_id === s.approver_id) {
      out[out.length - 1] = { ...s, step_label: `${prev.step_label} + ${s.step_label}` };
    } else out.push(s);
  }
  return out.map((s, i) => ({ ...s, seq: i + 1 }));
}

/** Day limits: within the manager limit a workflow stops before its Management steps. */
export function stepsForTier<T extends { approver_type: string }>(steps: T[], tier: "SELF" | "MANAGER" | "MANAGEMENT"): T[] {
  if (tier === "MANAGEMENT") return steps;
  const belowManagement = steps.filter((s) => s.approver_type !== "LIAISON_MANAGEMENT");
  return belowManagement.length ? belowManagement : steps;
}
