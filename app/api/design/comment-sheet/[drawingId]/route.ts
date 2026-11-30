import { NextResponse } from "next/server";
import ExcelJS from "exceljs";
import { supabaseAdmin } from "@/lib/supabase/service_role";
import { requireDesign, designScopeIdForDmacProject } from "@/lib/permissions/design-guard";

// Comment response sheet (BRD FR-26): every review comment on a drawing, revision by revision,
// with the designer's answers and where each comment was closed. Downloaded as Excel.
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function GET(_req: Request, { params }: { params: Promise<{ drawingId: string }> }) {
  const { drawingId } = await params;
  if (!UUID_RE.test(drawingId)) return new NextResponse("Invalid drawing", { status: 400 });

  const { data: drawing } = await supabaseAdmin
    .from("dmac_drawings")
    .select("id, drawing_number, title, project_id, deleted_at")
    .or(`id.eq.${drawingId},legacy_drawing_id.eq.${drawingId}`)
    .limit(1)
    .maybeSingle();
  if (!drawing || drawing.deleted_at) return new NextResponse("Drawing not found", { status: 404 });
  try {
    await requireDesign("any", await designScopeIdForDmacProject(drawing.project_id));
  } catch {
    return new NextResponse("Forbidden", { status: 403 });
  }

  const { data: revisions } = await supabaseAdmin
    .from("dmac_drawing_revisions")
    .select("id, rev_no")
    .eq("drawing_id", drawing.id)
    .order("rev_no");
  const revNo = new Map((revisions || []).map((r: any) => [r.id, r.rev_no]));
  const revIds = [...revNo.keys()];

  const [{ data: comments }, { data: decisions }] = await Promise.all([
    revIds.length
      ? supabaseAdmin
          .from("dmac_drawing_comments")
          .select("id, revision_id, comment_number, category, severity, comment_text, status, author_email, resolved_in_revision_id, created_at")
          .in("revision_id", revIds)
      : Promise.resolve({ data: [] as any[] }),
    revIds.length
      ? supabaseAdmin
          .from("dmac_review_steps")
          .select("revision_id, decision_code, remarks, decided_at")
          .in("revision_id", revIds)
          .order("decided_at")
      : Promise.resolve({ data: [] as any[] }),
  ]);
  const commentIds = (comments || []).map((c: any) => c.id);
  const { data: threads } = commentIds.length
    ? await supabaseAdmin
        .from("dmac_comment_threads")
        .select("comment_id, author_role, author_email, message, revision_id, created_at")
        .in("comment_id", commentIds)
        .order("created_at")
    : { data: [] as any[] };

  const answersBy = new Map<string, any[]>();
  for (const t of threads || []) {
    const list = answersBy.get(t.comment_id) || [];
    list.push(t);
    answersBy.set(t.comment_id, list);
  }
  const decisionBy = new Map<string, any>();
  for (const d of decisions || []) decisionBy.set(d.revision_id, d);

  const fmt = (iso: string | null | undefined) =>
    iso ? new Date(iso).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric", timeZone: "Asia/Kolkata" }) : "";

  const wb = new ExcelJS.Workbook();
  wb.creator = "Chandak Workspace";
  const ws = wb.addWorksheet("Comment response sheet");
  ws.addRow([`Comment response sheet: ${drawing.drawing_number}`]).font = { bold: true, size: 13 };
  ws.addRow([drawing.title]);
  ws.addRow([`Exported ${fmt(new Date().toISOString())}`]);
  ws.addRow([]);
  const header = ws.addRow([
    "Revision", "Review code", "Review remarks", "No.", "Category", "Severity", "Comment", "Raised by", "Raised on",
    "Designer response", "Responded on", "Status", "Closed in",
  ]);
  header.font = { bold: true };
  header.eachCell((c) => {
    c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFEFF1F5" } };
    c.border = { bottom: { style: "thin" } };
  });

  const sorted = [...(comments || [])].sort(
    (a: any, b: any) => (revNo.get(a.revision_id) ?? 0) - (revNo.get(b.revision_id) ?? 0) || a.comment_number - b.comment_number
  );
  for (const c of sorted) {
    const dec = decisionBy.get(c.revision_id);
    const answers = (answersBy.get(c.id) || []).filter((t: any) => t.author_role === "DESIGN");
    ws.addRow([
      `R${revNo.get(c.revision_id) ?? ""}`,
      dec?.decision_code || "",
      dec?.remarks || "",
      c.comment_number,
      c.category,
      c.severity || "",
      c.comment_text,
      c.author_email || "",
      fmt(c.created_at),
      answers.map((a: any) => a.message).join("\n"),
      answers.length ? fmt(answers[answers.length - 1].created_at) : "",
      c.status === "RESOLVED" ? "Closed" : c.status === "OPEN" ? "Open" : c.status,
      c.resolved_in_revision_id ? `R${revNo.get(c.resolved_in_revision_id) ?? ""}` : "",
    ]);
  }
  const widths = [9, 11, 28, 6, 14, 10, 50, 26, 13, 50, 13, 9, 10];
  widths.forEach((w, i) => {
    ws.getColumn(i + 1).width = w;
    ws.getColumn(i + 1).alignment = { vertical: "top", wrapText: i === 2 || i === 6 || i === 9 };
  });
  ws.views = [{ state: "frozen", ySplit: 5 }];

  const buf = await wb.xlsx.writeBuffer();
  const safe = String(drawing.drawing_number).replace(/[^A-Za-z0-9_-]/g, "_");
  return new NextResponse(Buffer.from(buf as ArrayBuffer), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="${safe}_comment_response_sheet.xlsx"`,
      "Cache-Control": "no-store",
    },
  });
}
