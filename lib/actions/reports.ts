"use server";

import { getVisibleTickets } from "@/lib/repositories/tickets";
import { getVisibleRequirements } from "@/lib/repositories/requirements";
import { hasAnyPermission } from "@/lib/permissions";
import { cookies } from "next/headers";
import { createClient as createServerClient } from "@/utils/supabase/server";
import { todayIST } from "@/lib/utils/date-utils";

async function requireReportCaller(allowedPerms: string[]): Promise<string> {
  const cookieStore = await cookies();
  const supabase = createServerClient(cookieStore);
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error("Unauthorized");
  if (!(await hasAnyPermission(user.id, allowedPerms))) {
    throw new Error("Forbidden");
  }
  return user.id;
}

function generateExecutiveCSV(title: string, data: any[], columns: { header: string; key: string | ((row: any) => string) }[]) {
  const lines: string[] = [];

  // Branding & Header
  lines.push(`"ENTERPRISE OPERATIONS INTELLIGENCE"`);
  lines.push(`"${title}"`);
  lines.push(`"Generated At: ${new Date().toISOString()}"`);
  lines.push("");

  // KPI Summary Block
  lines.push(`"--- EXECUTIVE SUMMARY ---"`);
  lines.push(`"Total Records: ${data.length}"`);
  const openCount = data.filter(d => !d.status?.is_closed).length;
  lines.push(`"Open/Pending: ${openCount}"`);
  lines.push(`"Resolved/Closed: ${data.length - openCount}"`);
  lines.push("");

  // Table Headers
  lines.push(columns.map(c => `"${c.header}"`).join(","));

  // Data Rows
  for (const row of data) {
    const rowValues = columns.map(c => {
      let val = typeof c.key === 'function' ? c.key(row) : row[c.key];
      if (val === null || val === undefined) val = "";
      
      // Escape quotes for CSV
      const escaped = String(val).replace(/"/g, '""');
      return `"${escaped}"`;
    });
    lines.push(rowValues.join(","));
  }

  // EOF
  lines.push("");
  lines.push(`"--- END OF REPORT ---"`);

  return lines.join("\n");
}

export async function exportTicketReport(_requestedUserId?: string) {
  const callerId = await requireReportCaller(["SUPER_ADMIN", "TICKETS_VIEW", "TICKETS_EXPORT", "TICKETS_MANAGE"]);
  // Enforce visibility explicitly using authenticated session userId (ignore client userId)
  const tickets = await getVisibleTickets(callerId);

  const columns = [
    { header: "Code", key: "code" },
    { header: "Subject", key: "subject" },
    { header: "Priority", key: (row: any) => row.priority?.priority_name || 'Unassigned' },
    { header: "Status", key: (row: any) => row.status?.status_name || 'UNKNOWN' },
    { header: "Assignee", key: (row: any) => row.assignee?.full_name || 'Unassigned' },
    { header: "Department", key: (row: any) => row.department?.name || 'Global' },
    { header: "Created At", key: "created_at" }
  ];

  const csv = generateExecutiveCSV("Ticket Operations Report", tickets, columns);
  
  return {
    filename: `Ticket_Report_${todayIST()}.csv`,
    mimeType: "text/csv",
    content: csv
  };
}

export async function exportRequirementReport(_requestedUserId?: string) {
  const callerId = await requireReportCaller(["SUPER_ADMIN", "REQUIREMENTS_VIEW", "REQUIREMENTS_EXPORT", "REQUIREMENTS_MANAGE", "REQUIREMENTS_APPROVE"]);
  // Enforce visibility explicitly using authenticated session userId (ignore client userId)
  const requirements = await getVisibleRequirements(callerId);

  const columns = [
    { header: "Req Code", key: "requirement_code" },
    { header: "Title", key: "title" },
    { header: "Priority", key: (row: any) => row.priority?.priority_name || 'Standard' },
    { header: "Status", key: (row: any) => row.status?.status_name || 'UNKNOWN' },
    { header: "Analyst", key: (row: any) => row.analyst?.full_name || 'Unassigned' },
    { header: "Completion %", key: (row: any) => `${row.completion_percentage || 0}%` },
    { header: "Created At", key: "created_at" }
  ];

  const csv = generateExecutiveCSV("Requirement Delivery & Governance Report", requirements, columns);
  
  return {
    filename: `Requirement_Report_${todayIST()}.csv`,
    mimeType: "text/csv",
    content: csv
  };
}
