import ExcelJS from "exceljs";

export interface ParsedTargetRevision {
  date: string; // ISO YYYY-MM-DD
  struck: boolean;
  label: string;
}

export interface ParsedRedFlagSubItem {
  seqNo: number;
  wingGroup: string | null;
  title: string;
  originalTargetDate: string | null;
  currentTargetDate: string | null;
  revisedDatesHistory: Array<{ date: string; label: string }>;
  rawText: string;
}

export interface ParsedRedFlagRow {
  siteName: string;
  serialNo: number;
  title: string;
  actionByLabel: string;
  impactCode: "HIGH" | "MEDIUM" | "LOW" | "INFO";
  statusCode: "OPEN" | "IN_PROGRESS" | "CLOSED";
  raisedOn: string | null;
  remarks: string;
  targetMode: "DATE" | "ACTION" | "INFO_ACTION" | "TBD";
  originalTargetDate: string | null;
  currentTargetDate: string | null;
  targetRevisions: ParsedTargetRevision[];
  subItems: ParsedRedFlagSubItem[];
}

export interface ParsedMilestoneRow {
  siteName: string;
  serialNo: number;
  title: string;
  currentTargetDate: string | null;
  targetMode: "DATE" | "TBD";
  remarks: string;
}

const MONTHS: Record<string, number> = {
  jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6,
  jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12,
};

/** Parses Excel dates like `12-Oct-26`, `28-Jul-2026`, `16-08-2026`, or JS Date into YYYY-MM-DD. */
export function parseFlexibleDate(raw: unknown): string | null {
  if (!raw) return null;
  if (raw instanceof Date && !Number.isNaN(raw.getTime())) {
    return raw.toISOString().slice(0, 10);
  }
  const s = String(raw).trim();
  if (!s) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;

  // dd-MMM-yy / dd-MMM-yyyy
  const m1 = s.match(/(\d{1,2})[\s\-/]+([A-Za-z]{3,9})[\s\-/]+(\d{2,4})/);
  if (m1) {
    const day = Number(m1[1]);
    const mon = MONTHS[m1[2].slice(0, 3).toLowerCase()];
    let yr = Number(m1[3]);
    if (yr < 100) yr += 2000;
    if (mon && day >= 1 && day <= 31 && yr >= 2020 && yr <= 2040) {
      return `${yr}-${String(mon).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
    }
  }

  // dd-MM-yyyy or dd-MM-yy
  const m2 = s.match(/(\d{1,2})[\s\-/](\d{1,2})[\s\-/](\d{2,4})/);
  if (m2) {
    const day = Number(m2[1]);
    const mon = Number(m2[2]);
    let yr = Number(m2[3]);
    if (yr < 100) yr += 2000;
    if (mon >= 1 && mon <= 12 && day >= 1 && day <= 31 && yr >= 2020 && yr <= 2040) {
      return `${yr}-${String(mon).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
    }
  }
  return null;
}

function cellPlainText(val: unknown): string {
  if (val === null || val === undefined) return "";
  if (val instanceof Date) return val.toISOString().slice(0, 10);
  if (typeof val === "object") {
    const o = val as any;
    if (Array.isArray(o.richText)) return o.richText.map((r: any) => r.text || "").join("");
    if ("result" in o) return cellPlainText(o.result);
    if ("text" in o) return String(o.text || "");
  }
  return String(val);
}

function extractDatesFromRuns(val: unknown): ParsedTargetRevision[] {
  const out: ParsedTargetRevision[] = [];
  const pushText = (txt: string, struck: boolean) => {
    const regex = /\b\d{1,2}[\s\-/]+(?:[A-Za-z]{3,9}|\d{1,2})[\s\-/]+\d{2,4}\b/g;
    let match: RegExpExecArray | null;
    while ((match = regex.exec(txt)) !== null) {
      const iso = parseFlexibleDate(match[0]);
      if (iso) out.push({ date: iso, struck, label: match[0].trim() });
    }
  };

  if (val instanceof Date) {
    const iso = val.toISOString().slice(0, 10);
    return [{ date: iso, struck: false, label: iso }];
  }
  if (val && typeof val === "object" && Array.isArray((val as any).richText)) {
    for (const run of (val as any).richText) {
      pushText(String(run.text || ""), Boolean(run.font?.strike));
    }
    return out;
  }
  pushText(cellPlainText(val), false);
  return out;
}

function resolveImpactAndStatus(cell: ExcelJS.Cell): {
  impactCode: "HIGH" | "MEDIUM" | "LOW" | "INFO";
  statusCode: "OPEN" | "CLOSED";
} {
  const fill: any = cell.fill;
  const argb = String(fill?.fgColor?.argb || "").toUpperCase();
  const theme = fill?.fgColor?.theme;
  const txt = cellPlainText(cell.value).toLowerCase();

  if (argb === "FF00B050" || txt.includes("closed")) {
    return { impactCode: "HIGH", statusCode: "CLOSED" };
  }
  if (argb === "FFFF0000" || txt.includes("high")) {
    return { impactCode: "HIGH", statusCode: "OPEN" };
  }
  if (argb === "FFFFFF00" || txt.includes("low")) {
    return { impactCode: "LOW", statusCode: "OPEN" };
  }
  if (argb === "FFF9956D" || theme === 5 || txt.includes("med")) {
    return { impactCode: "MEDIUM", statusCode: "OPEN" };
  }
  return { impactCode: "HIGH", statusCode: "OPEN" };
}

function parseSubItemsFromRemarks(remarksVal: unknown): ParsedRedFlagSubItem[] {
  const plain = cellPlainText(remarksVal);
  if (!plain.trim()) return [];

  // Map date -> struck? across the remarks cell so each sub-item keeps its revision trail
  const lineRuns: Array<{ text: string; dates: ParsedTargetRevision[] }> = [];
  if (remarksVal && typeof remarksVal === "object" && Array.isArray((remarksVal as any).richText)) {
    let curLine = "";
    let curDates: ParsedTargetRevision[] = [];
    for (const run of (remarksVal as any).richText) {
      const struck = Boolean(run.font?.strike);
      const parts = String(run.text || "").split("\n");
      parts.forEach((p: string, idx: number) => {
        curLine += p;
        for (const d of extractDatesFromRuns({ richText: [{ text: p, font: { strike: struck } }] })) {
          curDates.push(d);
        }
        if (idx < parts.length - 1) {
          lineRuns.push({ text: curLine.trim(), dates: curDates });
          curLine = "";
          curDates = [];
        }
      });
    }
    if (curLine.trim() || curDates.length) lineRuns.push({ text: curLine.trim(), dates: curDates });
  } else {
    for (const line of plain.split(/\r?\n/)) {
      const trimmed = line.trim();
      lineRuns.push({ text: trimmed, dates: extractDatesFromRuns(trimmed) });
    }
  }

  let activeWing: string | null = null;
  const subItems: ParsedRedFlagSubItem[] = [];
  let seq = 1;

  for (const lr of lineRuns) {
    if (!lr.text) continue;
    if (/^([AB]\)|Plot\s+[A-Z]|Tower\s+\d+|Soc\.|Sale\s+)/i.test(lr.text) && !/^\d+[\.\-\)]/.test(lr.text)) {
      activeWing = lr.text.replace(/:$/, "");
      continue;
    }
    if (/^\d+\s*[\.\-\)]\s+/.test(lr.text)) {
      const cleanTitle = lr.text
        .replace(/^\d+\s*[\.\-\)]\s+/, "")
        .replace(/(\s*[-=]\s*\d{1,2}[\s\-/]+(?:[A-Za-z]{3,9}|\d{1,2})[\s\-/]+\d{2,4}.*)$/, "")
        .trim();
      const struck = lr.dates.filter((d) => d.struck);
      const active = lr.dates.filter((d) => !d.struck);
      const orig = (struck[0] || active[0] || null)?.date || null;
      const cur = (active[active.length - 1] || struck[struck.length - 1] || null)?.date || null;
      subItems.push({
        seqNo: seq++,
        wingGroup: activeWing,
        title: cleanTitle || lr.text.slice(0, 160),
        originalTargetDate: orig,
        currentTargetDate: cur,
        revisedDatesHistory: struck.map((d) => ({ date: d.date, label: d.label })),
        rawText: lr.text,
      });
    }
  }

  return subItems;
}

/** Parses both Red Flag Sheet (`Sheet2`) and Readiness Milestones Sheet (`Sheet1`) from a workbook buffer or path. */
export async function parseRedFlagWorkbook(source: Buffer | ArrayBuffer | string): Promise<{
  redFlags: ParsedRedFlagRow[];
  milestones: ParsedMilestoneRow[];
}> {
  const wb = new ExcelJS.Workbook();
  if (typeof source === "string") {
    await wb.xlsx.readFile(source);
  } else {
    const buf = source instanceof ArrayBuffer ? Buffer.from(source) : source;
    await wb.xlsx.load(buf as any);
  }

  const redFlags: ParsedRedFlagRow[] = [];
  const wsFlags = wb.getWorksheet("Sheet2") || wb.worksheets[0];
  if (wsFlags) {
    let currentSite = "";
    let autoSerial = 1;
    for (let r = 6; r <= wsFlags.rowCount; r++) {
      const row = wsFlags.getRow(r);
      const c1 = cellPlainText(row.getCell(1).value).trim();
      const c3 = cellPlainText(row.getCell(3).value).trim();
      const c4 = cellPlainText(row.getCell(4).value).trim();
      const c6Raw = cellPlainText(row.getCell(6).value).trim();
      const c7Val = row.getCell(7).value;
      const c7 = cellPlainText(c7Val).trim();
      const c8Val = row.getCell(8).value;
      const c8 = cellPlainText(c8Val).trim();

      const c1Fill: any = row.getCell(1).fill;
      const isSectionBanner =
        String(c1Fill?.fgColor?.argb || "").toUpperCase() === "FF0070C0" ||
        (c1 && c1 === c3 && c1 === c4);

      if (isSectionBanner) {
        currentSite = c1.replace(/\s+/g, " ").trim();
        autoSerial = 1;
        continue;
      }
      if (!c3 && !c7) continue;

      const siteName = (c1 || currentSite).replace(/\s+/g, " ").trim();
      if (!siteName) continue;

      const serialRaw = Number(cellPlainText(row.getCell(2).value));
      const serialNo = Number.isFinite(serialRaw) && serialRaw > 0 ? serialRaw : autoSerial;
      autoSerial = serialNo + 1;

      const { impactCode: cellImpact, statusCode } = resolveImpactAndStatus(row.getCell(5));
      const raisedDates = extractDatesFromRuns(row.getCell(6).value);
      const raisedOn = raisedDates[0]?.date || parseFlexibleDate(c6Raw);

      let targetMode: ParsedRedFlagRow["targetMode"] = "DATE";
      let impactCode: ParsedRedFlagRow["impactCode"] = cellImpact;
      if (/^info\/?action$/i.test(c8)) {
        targetMode = "INFO_ACTION";
        impactCode = "INFO";
      } else if (/^action$/i.test(c8)) {
        targetMode = "ACTION";
      } else if (!c8) {
        targetMode = "TBD";
      }

      const targetDatesC8 = extractDatesFromRuns(c8Val);
      const subItems = parseSubItemsFromRemarks(c7Val);
      const allRevs = targetDatesC8.length > 0 ? targetDatesC8 : extractDatesFromRuns(c7Val);
      const struckRevs = allRevs.filter((d) => d.struck);
      const activeRevs = allRevs.filter((d) => !d.struck);

      const originalTargetDate =
        (struckRevs[0] || activeRevs[0] || targetDatesC8[0] || null)?.date || null;
      const currentTargetDate =
        (targetDatesC8.filter((d) => !d.struck).slice(-1)[0] ||
          targetDatesC8.slice(-1)[0] ||
          activeRevs.slice(-1)[0] ||
          struckRevs.slice(-1)[0] ||
          null)?.date || null;

      if (targetDatesC8.length > 0) targetMode = "DATE";

      redFlags.push({
        siteName,
        serialNo,
        title: c3 ? c3.replace(/\s+/g, " ").trim() : c7.split("\n")[0].slice(0, 120),
        actionByLabel: c4.replace(/\s+/g, " ").trim() || "Site Team",
        impactCode,
        statusCode,
        raisedOn,
        remarks: c7,
        targetMode,
        originalTargetDate,
        currentTargetDate,
        targetRevisions: allRevs,
        subItems,
      });
    }
  }

  const milestones: ParsedMilestoneRow[] = [];
  const wsMile = wb.getWorksheet("Sheet1");
  if (wsMile) {
    let curProject = "";
    let seq = 1;
    for (let r = 3; r <= wsMile.rowCount; r++) {
      const row = wsMile.getRow(r);
      const c4 = cellPlainText(row.getCell(4).value).trim();
      const c5 = cellPlainText(row.getCell(5).value).trim();
      const c6 = parseFlexibleDate(row.getCell(6).value);
      const c7 = cellPlainText(row.getCell(7).value).trim();

      if (c4 && c4 === c5 && !c6) {
        curProject = c4;
        seq = 1;
        continue;
      }
      if (!c5 || !curProject) continue;
      milestones.push({
        siteName: curProject,
        serialNo: seq++,
        title: c5,
        currentTargetDate: c6,
        targetMode: c6 ? "DATE" : "TBD",
        remarks: c7,
      });
    }
  } else {
    const wsExportMile = wb.getWorksheet("Readiness Milestones");
    if (wsExportMile) {
      for (let r = 2; r <= wsExportMile.rowCount; r++) {
        const row = wsExportMile.getRow(r);
        const sr = Number(cellPlainText(row.getCell(1).value));
        const siteName = cellPlainText(row.getCell(2).value).trim();
        const title = cellPlainText(row.getCell(3).value).trim();
        const endDate = parseFlexibleDate(row.getCell(4).value);
        const remarks = cellPlainText(row.getCell(5).value).trim();
        if (!siteName || !title) continue;
        milestones.push({
          siteName,
          serialNo: Number.isFinite(sr) && sr > 0 ? sr : r - 1,
          title,
          currentTargetDate: endDate,
          targetMode: endDate ? "DATE" : "TBD",
          remarks,
        });
      }
    }
  }

  return { redFlags, milestones };
}

/** Exports live Task Tracker Red Flags & Milestones to an Excel workbook matching the Chandak Group template. */
export async function buildRedFlagExportWorkbook(params: {
  asOfLabel: string;
  items: Array<{
    code: string;
    siteName: string;
    serialNo: number;
    title: string;
    actionByLabel: string;
    impactCode: string;
    statusCode: string;
    raisedOn: string | null;
    latestRemarks: string | null;
    originalTargetDate: string | null;
    currentTargetDate: string | null;
    targetMode: string;
    revisedHistoryDates: string[];
  }>;
  milestones: Array<{
    siteName: string;
    serialNo: number;
    title: string;
    currentTargetDate: string | null;
    latestRemarks: string | null;
  }>;
}): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("All Project Red Flags");

  ws.mergeCells("A1:C1");
  ws.getCell("A1").value = "CHANDAK GROUP";
  ws.getCell("A1").font = { bold: true, size: 13 };
  ws.mergeCells("A2:C2");
  ws.getCell("A2").value = "ALL PROJECT'S RED FLAG SHEET";
  ws.getCell("A2").font = { bold: true, size: 11 };

  const legend = [
    { row: 1, label: "Low", argb: "FFFFFF00" },
    { row: 2, label: "Medium", argb: "FFF9956D" },
    { row: 3, label: "High impact", argb: "FFFF0000" },
    { row: 4, label: "Closed", argb: "FF00B050" },
  ];
  for (const l of legend) {
    ws.getCell(l.row, 4).value = l.label;
    ws.getCell(l.row, 5).fill = { type: "pattern", pattern: "solid", fgColor: { argb: l.argb } };
  }

  const hdr = ws.getRow(5);
  hdr.values = ["Site", "S.I.", "Issue Description", "Action By", "Impact", "Raised on", `Remarks / Status (${params.asOfLabel})`, "Target date"];
  hdr.eachCell((c) => {
    c.font = { bold: true, color: { argb: "FFFFFFFF" } };
    c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF1E293B" } };
  });

  const bySite = new Map<string, typeof params.items>();
  for (const item of params.items) {
    const arr = bySite.get(item.siteName) || [];
    arr.push(item);
    bySite.set(item.siteName, arr);
  }

  let rIdx = 6;
  for (const [siteName, rows] of bySite.entries()) {
    ws.mergeCells(rIdx, 1, rIdx, 8);
    const banner = ws.getCell(rIdx, 1);
    banner.value = siteName;
    banner.font = { bold: true, color: { argb: "FFFFFFFF" } };
    banner.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF0070C0" } };
    rIdx++;

    for (const item of rows) {
      const row = ws.getRow(rIdx);
      row.getCell(1).value = item.siteName;
      row.getCell(2).value = item.serialNo;
      row.getCell(3).value = item.title;
      row.getCell(4).value = item.actionByLabel;
      const impactColor =
        item.statusCode === "CLOSED"
          ? "FF00B050"
          : item.impactCode === "HIGH"
          ? "FFFF0000"
          : item.impactCode === "LOW"
          ? "FFFFFF00"
          : "FFF9956D";
      row.getCell(5).fill = { type: "pattern", pattern: "solid", fgColor: { argb: impactColor } };
      row.getCell(6).value = item.raisedOn || "";
      row.getCell(7).value = item.latestRemarks || "";

      if (item.revisedHistoryDates.length > 0 || item.currentTargetDate) {
        const richText: ExcelJS.RichText[] = [];
        for (const oldDate of item.revisedHistoryDates) {
          richText.push({ text: `${oldDate}\n`, font: { strike: true, color: { argb: "FF64748B" } } });
        }
        if (item.currentTargetDate) {
          richText.push({ text: item.currentTargetDate, font: { bold: true } });
        }
        row.getCell(8).value = { richText };
      } else {
        row.getCell(8).value = item.targetMode === "INFO_ACTION" ? "Info/Action" : item.targetMode === "ACTION" ? "Action" : "";
      }
      row.alignment = { wrapText: true, vertical: "top" };
      rIdx++;
    }
  }

  ws.columns = [
    { width: 24 }, { width: 8 }, { width: 34 }, { width: 18 },
    { width: 12 }, { width: 14 }, { width: 55 }, { width: 18 },
  ];

  const wsMile = wb.addWorksheet("Readiness Milestones");
  wsMile.addRow(["Sr. No.", "Project", "Activity", "End Date", "Remarks"]).eachCell((c) => {
    c.font = { bold: true };
  });
  for (const m of params.milestones) {
    wsMile.addRow([m.serialNo, m.siteName, m.title, m.currentTargetDate || "", m.latestRemarks || ""]);
  }
  wsMile.columns = [{ width: 10 }, { width: 22 }, { width: 38 }, { width: 15 }, { width: 40 }];

  const out = await wb.xlsx.writeBuffer();
  return Buffer.from(out as ArrayBuffer);
}
