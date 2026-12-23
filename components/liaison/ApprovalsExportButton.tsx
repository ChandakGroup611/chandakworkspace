"use client";

import React, { useState } from "react";
import { FileSpreadsheet } from "lucide-react";
import { AppButton } from "@/components/ui/AppButton";
import { todayIST } from "@/lib/utils/date-utils";
import type { LiaisonApprovalRequest } from "@/lib/liaison/constants";
import type { StageApprovalRow } from "@/lib/actions/liaison";
import type { ReviewItem } from "./ApprovalReview";
import { downloadWorkbook } from "./excel";
import { fmtDate, fmtDateTime } from "./bits";

const TYPE_LABEL: Record<string, string> = {
  DUE_DATE_EXTENSION: "Due date extension",
  DAILY_SIGNOFF: "Daily work sign-off",
  TASK_COMPLETION: "Task completion",
};

export function ApprovalsExportButton({
  pendingItems,
  workflowRequests,
  sentBack,
}: {
  pendingItems: ReviewItem[];
  workflowRequests: LiaisonApprovalRequest[];
  sentBack: StageApprovalRow[];
}) {
  const [exporting, setExporting] = useState(false);
  const total = pendingItems.length + workflowRequests.length + sentBack.length;

  async function handleExport() {
    setExporting(true);
    try {
      await downloadWorkbook(`liaison-approvals-${todayIST()}.xlsx`, [
        {
          name: "Pending decisions",
          columns: [
            { header: "Type", key: "label", width: 18 },
            { header: "Code", key: "code", width: 20 },
            { header: "Title", key: "title", width: 34 },
            { header: "Details", key: "sub", width: 38 },
            { header: "Sent at", key: "sent_at", width: 20 },
            { header: "Late", key: "late", width: 8 },
          ],
          rows: pendingItems.map((i) => ({
            label: i.label,
            code: i.code,
            title: i.title,
            sub: i.sub,
            sent_at: i.sent_at ? fmtDateTime(i.sent_at) : "",
            late: i.late ? "Yes" : "No",
          })),
        },
        {
          name: "Workflow requests",
          columns: [
            { header: "Request #", key: "request_no", width: 16 },
            { header: "Type", key: "type", width: 22 },
            { header: "Status", key: "status", width: 12 },
            { header: "Project", key: "project", width: 20 },
            { header: "Milestone / Task", key: "ref", width: 26 },
            { header: "Requester", key: "requester", width: 20 },
            { header: "Title", key: "title", width: 32 },
            { header: "Reason", key: "reason", width: 32 },
            { header: "Step", key: "step", width: 10 },
            { header: "Created at", key: "created_at", width: 20 },
            { header: "Decided at", key: "decided_at", width: 20 },
            { header: "Decision note", key: "decision_note", width: 30 },
          ],
          rows: workflowRequests.map((r) => ({
            request_no: r.request_no,
            type: TYPE_LABEL[r.request_type] || r.request_type,
            status: r.status,
            project: r.project_name || "",
            ref: [r.case_no, r.task_no ? `T-${r.task_no}` : ""].filter(Boolean).join(" · "),
            requester: r.requester_name,
            title: r.title,
            reason: r.reason || "",
            step: `${r.current_step_seq} / ${r.total_steps}`,
            created_at: r.created_at ? fmtDateTime(r.created_at) : "",
            decided_at: r.decided_at ? fmtDateTime(r.decided_at) : "",
            decision_note: r.decision_note || "",
          })),
        },
        {
          name: "Sent back stages",
          columns: [
            { header: "Milestone #", key: "case_no", width: 14 },
            { header: "Stage #", key: "seq", width: 9 },
            { header: "Stage", key: "name", width: 30 },
            { header: "Project", key: "project", width: 20 },
            { header: "Owner", key: "owner", width: 20 },
            { header: "Approver", key: "approver", width: 20 },
            { header: "Planned start", key: "start", width: 14 },
            { header: "Planned end", key: "end", width: 14 },
            { header: "Documents", key: "docs", width: 11 },
            { header: "Note", key: "note", width: 34 },
          ],
          rows: sentBack.map((s) => ({
            case_no: s.case_no,
            seq: s.seq,
            name: s.name,
            project: s.project_name,
            owner: s.owner_name || "",
            approver: s.approver_name || "",
            start: s.planned_start ? fmtDate(s.planned_start) : "",
            end: s.planned_end ? fmtDate(s.planned_end) : "",
            docs: s.documents,
            note: s.plan_note || "",
          })),
        },
      ]);
    } finally {
      setExporting(false);
    }
  }

  return (
    <AppButton
      type="button"
      size="sm"
      variant="outline"
      isLoading={exporting}
      disabled={total === 0}
      onClick={handleExport}
      leftIcon={<FileSpreadsheet className="h-3.5 w-3.5" />}
    >
      Export to Excel
    </AppButton>
  );
}
