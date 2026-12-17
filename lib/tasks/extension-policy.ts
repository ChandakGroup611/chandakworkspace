export interface TaskExtensionPolicy {
  id?: string;
  policy_key: string;
  self_extend_max_days: number;
  tl_approval_max_days: number;
  manager_approval_min_days: number;
  mid_tier_approver: "TL" | "MANAGER";
  super_admin_can_direct_extend: boolean;
}

export const DEFAULT_TASK_EXTENSION_POLICY: TaskExtensionPolicy = {
  policy_key: "DEFAULT",
  self_extend_max_days: 2,
  tl_approval_max_days: 5,
  manager_approval_min_days: 10,
  mid_tier_approver: "MANAGER",
  super_admin_can_direct_extend: true,
};

export function resolveExtensionApprovalTier(
  addedDays: number,
  policy: TaskExtensionPolicy
): "SELF" | "TL" | "MANAGER" {
  const days = Math.max(0, Math.round(addedDays));
  if (days <= policy.self_extend_max_days) return "SELF";
  if (days <= policy.tl_approval_max_days) return "TL";
  if (days <= policy.manager_approval_min_days) return policy.mid_tier_approver;
  return "MANAGER";
}
