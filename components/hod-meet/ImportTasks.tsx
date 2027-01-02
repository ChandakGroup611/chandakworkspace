"use client";

import React, { useState, useTransition } from "react";
import Link from "next/link";
import { toast } from "react-toastify";
import { Download, Upload } from "lucide-react";
import { showActionError } from "@/components/hod-meet/shared/actionError";
import { confirmAction } from "@/components/ui/feedback/confirm";
import { Card, fieldClass } from "@/components/hod-meet/bits";
import { downloadWorkbook } from "@/components/hod-meet/shared/excel";
import { importHodTasks, type HodImportRow } from "@/lib/actions/hod-meet";
import { useHodLists } from "@/components/hod-meet/ListsContext";

/** What each column means, shown on the page and in the template's "How to fill" sheet. */
function columnHelp(statuses: string[], priorities: string[]): { column: string; required: string; write: string }[] {
  return [
    { column: "Title *", required: "Required", write: "The task name, up to 300 characters." },
    { column: "Task list", required: "Optional", write: "Name of the task list. A list that doesn't exist yet is created. Empty: no task list." },
    { column: "Owner (email or name)", required: "Optional", write: "Email or full name of someone with access to this project. Empty: you are the owner." },
    { column: "Start date", required: "Optional", write: "07 Dec 2026, 07-12-2026 or 2026-12-07." },
    { column: "Due date", required: "Optional", write: "Same formats as the start date. Empty: no due date." },
    { column: "Priority", required: "Optional", write: `One of: ${priorities.join(", ")}. Empty: None.` },
    { column: "Status", required: "Optional", write: `One of: ${statuses.join(", ")}. Empty: Open.` },
    { column: "Description", required: "Optional", write: "Any notes." },
  ];
}

const COLS: { key: keyof HodImportRow; header: string; aliases: string[] }[] = [
  { key: "title", header: "Title *", aliases: ["title *", "title*", "title", "task", "task name", "name"] },
  { key: "task_list", header: "Task list", aliases: ["task list", "tasklist", "list"] },
  { key: "owner", header: "Owner (email or name)", aliases: ["owner", "owner (email or name)", "owner email", "assigned to", "assignee"] },
  { key: "start_date", header: "Start date", aliases: ["start date", "start"] },
  { key: "due_date", header: "Due date", aliases: ["due date", "due", "end date"] },
  { key: "priority", header: "Priority", aliases: ["priority"] },
  { key: "status", header: "Status", aliases: ["status"] },
  { key: "description", header: "Description", aliases: ["description", "details", "notes"] },
];

function toDay(v: unknown): string {
  if (v instanceof Date && !Number.isNaN(v.getTime())) {
    const d = new Date(v.getTime() - v.getTimezoneOffset() * 60000);
    return d.toISOString().slice(0, 10);
  }
  const s = String(v ?? "").trim();
  if (!s) return "";
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  const m = s.match(/^(\d{1,2})[-/. ](\d{1,2}|[A-Za-z]{3,})[-/. ](\d{2,4})$/);
  if (m) {
    const months = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
    const mm = /^\d+$/.test(m[2]) ? Number(m[2]) : months.indexOf(m[2].slice(0, 3).toLowerCase()) + 1;
    const yy = m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3]);
    if (mm >= 1 && mm <= 12) return `${yy}-${String(mm).padStart(2, "0")}-${String(Number(m[1])).padStart(2, "0")}`;
  }
  return s;
}

export function ImportTasks({ projects, initialProject }: { projects: { id: string; code: string; name: string }[]; initialProject: string }) {
  const { statuses: TASK_STATUSES, priorities: PRIORITIES } = useHodLists();
  const [pending, start] = useTransition();
  const [project, setProject] = useState(initialProject);
  const [fileName, setFileName] = useState("");
  const [rows, setRows] = useState<HodImportRow[]>([]);
  const [result, setResult] = useState<{ line: number; ok: boolean; message: string }[] | null>(null);
  const [done, setDone] = useState<number | null>(null);

  const read = async (file: File | undefined) => {
    setResult(null);
    setDone(null);
    setRows([]);
    if (!file) return;
    setFileName(file.name);
    try {
      const XLSX = await import("xlsx");
      const wb = XLSX.read(await file.arrayBuffer(), { type: "array", cellDates: true });
      const ws = wb.Sheets[wb.SheetNames[0]];
      const raw = XLSX.utils.sheet_to_json<Record<string, unknown>>(ws, { defval: "", raw: true });
      const parsed = raw
        .map((r) => {
          const out: HodImportRow = { title: "" };
          for (const [h, v] of Object.entries(r)) {
            const col = COLS.find((c) => c.aliases.includes(h.trim().toLowerCase()));
            if (!col) continue;
            (out as unknown as Record<string, string>)[col.key] = col.key.endsWith("_date") ? toDay(v) : String(v ?? "").trim();
          }
          return out;
        })
        .filter((r) => Object.values(r).some((v) => String(v || "").trim()));
      if (!parsed.length) return showActionError("No task rows found. Use the template's column names.");
      if (parsed.length > 500) return showActionError("Import up to 500 tasks at a time.");
      setRows(parsed);
    } catch {
      showActionError("Couldn't read this file. Save it as .xlsx or .csv and try again.");
    }
  };

  const run = (check: boolean) =>
    start(async () => {
      const r = await importHodTasks(project, rows, check);
      if (!r.success) return showActionError(r.error);
      setResult(r.data.rows);
      if (!check) {
        setDone(r.data.added);
        toast.success(`${r.data.added} task${r.data.added === 1 ? "" : "s"} added`);
      }
    });

  const bad = result?.filter((r) => !r.ok) || [];
  const proj = projects.find((p) => p.id === project);

  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_320px]">
      <Card title="Import tasks">
        <div className="space-y-3">
          <label className="block text-[13px]">
            <span className="mb-1 block text-muted">Project</span>
            <select value={project} onChange={(e) => { setProject(e.target.value); setResult(null); setDone(null); }} className={fieldClass}>
              <option value="">Pick a project</option>
              {projects.map((p) => <option key={p.id} value={p.id}>{p.code} · {p.name}</option>)}
            </select>
          </label>
          <div>
            <input id="hod-import-file" type="file" accept=".xlsx,.xls,.csv" className="sr-only" onChange={(e) => read(e.target.files?.[0])} />
            <label htmlFor="hod-import-file" className="inline-flex h-10 cursor-pointer items-center gap-2 rounded-md border border-border px-3 text-[13.5px] font-medium hover:bg-surface-hover sm:h-9">
              <Upload className="h-4 w-4" /> {fileName ? "Choose another file" : "Choose a file"}
            </label>
            {fileName && <span className="ml-2 text-[13px] text-subtle">{fileName} · {rows.length} row{rows.length === 1 ? "" : "s"}</span>}
          </div>
          {rows.length > 0 && (
            <div className="flex flex-wrap gap-2">
              <button type="button" disabled={pending || !project || done !== null} onClick={() => run(true)} className="inline-flex h-10 items-center rounded-md border border-border px-4 text-[14px] font-medium disabled:opacity-50 sm:h-9">
                Check rows
              </button>
              <button
                type="button"
                disabled={pending || !project || !result || bad.length === result.length || done !== null}
                onClick={async () => {
                  if (await confirmAction(`Add ${result!.length - bad.length} task${result!.length - bad.length === 1 ? "" : "s"} to ${proj?.name}?${bad.length ? ` ${bad.length} row${bad.length === 1 ? "" : "s"} with problems will be skipped.` : ""}`)) run(false);
                }}
                className="inline-flex h-10 items-center rounded-md bg-primary px-4 text-[14px] font-semibold text-primary-foreground disabled:opacity-50 sm:h-9"
              >
                {pending ? "Working…" : result ? `Add ${result.length - bad.length} tasks` : "Add tasks"}
              </button>
            </div>
          )}
          {!result && rows.length > 0 && <p className="text-[12.5px] text-muted">Check the rows first; nothing is saved until you press Add.</p>}
          {done !== null && (
            <p className="rounded-md border border-success-border bg-success-soft px-3 py-2 text-[13.5px] text-success-text">
              {done} task{done === 1 ? "" : "s"} added. <Link href={`/leadership-action-meeting/projects/${project}`} className="font-semibold underline">Open the project</Link>
            </p>
          )}
          {result && (
            <div className="max-h-[420px] overflow-auto rounded-md border border-border">
              <table className="w-full text-[13px]">
                <thead className="sticky top-0 bg-surface text-left text-[12px] text-muted">
                  <tr><th className="px-3 py-2">Row</th><th className="px-3 py-2">Title</th><th className="px-3 py-2">Result</th></tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {result.map((r) => (
                    <tr key={r.line}>
                      <td className="px-3 py-1.5 tabular-nums text-muted">{r.line}</td>
                      <td className="px-3 py-1.5">{rows[r.line - 2]?.title || "—"}</td>
                      <td className={`px-3 py-1.5 ${r.ok ? "text-success-text" : "text-danger-text"}`}>{r.message}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </Card>
      <Card title="How it works">
        <p className="mb-2 text-[13px] text-subtle">Pick the project first, then upload the file. The project is not a column: one file fills one project.</p>
        <table className="mb-3 w-full text-[12.5px]">
          <thead><tr className="text-left text-muted"><th className="py-1 font-medium">Column</th><th className="py-1 font-medium">Needed</th></tr></thead>
          <tbody className="divide-y divide-border">
            {columnHelp(TASK_STATUSES, PRIORITIES).map((c) => (
              <tr key={c.column} title={c.write}><td className="py-1 pr-2">{c.column}</td><td className={`py-1 ${c.required === "Required" ? "font-semibold text-danger-text" : "text-muted"}`}>{c.required}</td></tr>
            ))}
          </tbody>
        </table>
        <ol className="list-decimal space-y-1.5 pl-4 text-[13px] text-subtle">
          <li>Download the template and fill one row per task.</li>
          <li>Owner is the person&apos;s email or full name. They must already have Leadership Action Meeting access to the project. Left empty, you are the owner.</li>
          <li>Due date is optional. Dates can be 07 Dec 2026, 07-12-2026 or 2026-12-07.</li>
          <li>A task list that doesn&apos;t exist yet is created.</li>
          <li>Priority: {PRIORITIES.join(", ")}. Status: {TASK_STATUSES.join(", ")}.</li>
          <li>Each owner gets one alert for all their new tasks.</li>
        </ol>
        <button
          type="button"
          onClick={() =>
            downloadWorkbook("Leadership Action Meeting task import template.xlsx", [
              {
                name: "Tasks",
                columns: COLS.map((c) => ({ header: c.header, key: c.key, width: c.key === "title" || c.key === "description" ? 36 : 20 })),
                rows: [{ title: "Submit revised plan to authority", task_list: "Approvals", owner: "name@chandakgroup.com", start_date: "2027-01-04", due_date: "2027-01-20", priority: "High", status: "Open", description: "" }],
              },
              {
                name: "How to fill",
                columns: [{ header: "Column", key: "column", width: 26 }, { header: "Needed", key: "required", width: 12 }, { header: "What to write", key: "write", width: 80 }],
                rows: columnHelp(TASK_STATUSES, PRIORITIES),
              },
            ])
          }
          className="mt-3 inline-flex h-10 items-center gap-2 rounded-md border border-border px-3 text-[13.5px] font-medium hover:bg-surface-hover sm:h-9"
        >
          <Download className="h-4 w-4" /> Download template
        </button>
      </Card>
    </div>
  );
}
