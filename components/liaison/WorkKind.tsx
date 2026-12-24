import React from "react";
import Link from "next/link";
import { AppBadge } from "@/components/ui/AppBadge";
import { WORK_ORIGIN_HELP, WORK_ORIGIN_LABEL, WORK_ORIGIN_VARIANT, workLinkLabel, type WorkOrigin } from "@/lib/liaison/work-kind";

/** "Daily activity", "Planned task", "Milestone stage task", ... as a badge with a tooltip. */
export function WorkKindBadge({ origin }: { origin: WorkOrigin }) {
  return (
    <span title={WORK_ORIGIN_HELP[origin]}>
      <AppBadge variant={WORK_ORIGIN_VARIANT[origin]}>{WORK_ORIGIN_LABEL[origin]}</AppBadge>
    </span>
  );
}

/** What the work is for: the milestone (and step), the sub-project, or the project only. */
export function WorkLinkText({
  row,
  className = "",
}: {
  row: { case_id?: string | null; case_no?: string | null; stage_seq?: number | null; stage_name?: string | null; sub_project_name?: string | null; project_name?: string };
  className?: string;
}) {
  const label = workLinkLabel(row);
  return row.case_id ? (
    <Link href={`/liaison/cases/${row.case_id}`} className={`text-primary hover:underline ${className}`} title={row.stage_name ? `Step ${row.stage_seq}: ${row.stage_name}` : undefined}>
      {label}
    </Link>
  ) : (
    <span className={`text-subtle ${className}`}>{label}</span>
  );
}

export const WORK_ORIGIN_OPTIONS: { id: WorkOrigin; label: string }[] = (["daily", "task", "stage", "repeat", "none"] as WorkOrigin[]).map((id) => ({ id, label: WORK_ORIGIN_LABEL[id] }));
