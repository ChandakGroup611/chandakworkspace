export interface ParsedSessionNotes {
  h1Cat: string;
  h1Note: string;
  h2Cat: string;
  h2Note: string;
  fdCat: string;
  fdNote: string;
}

const BRACKET_RE = /\[(1st Half|2nd Half|Full Day)\s*[·•-]\s*([^\]]+)\]\s*([\s\S]*?)(?=\s*\|\s*\[(?:1st Half|2nd Half|Full Day)\s*[·•-]|$)/gi;
const COLON_RE = /(1st Half|2nd Half|Full Day)\s*:\s*([\s\S]*?)(?=\s*\|\s*(?:1st Half|2nd Half|Full Day)\s*:|$)/gi;

/**
 * Parses saved activity session strings into structured 1st Half, 2nd Half, and Full Day fields.
 * Never returns raw "[1st Half · ...]" bracket syntax inside note values.
 */
export function parseSessionNotes(
  notes?: string | null,
  firstHalfLog?: string | null,
  secondHalfLog?: string | null,
  fallbackCategory?: string | null
): ParsedSessionNotes {
  const out: ParsedSessionNotes = {
    h1Cat: "",
    h1Note: "",
    h2Cat: "",
    h2Note: "",
    fdCat: "",
    fdNote: "",
  };

  const raw = String(notes || "").trim();
  let matched = false;

  if (raw) {
    BRACKET_RE.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = BRACKET_RE.exec(raw)) !== null) {
      matched = true;
      const label = m[1].toLowerCase();
      const cat = m[2].trim();
      const txt = m[3].trim();
      if (label === "1st half") {
        out.h1Cat = cat;
        out.h1Note = txt;
      } else if (label === "2nd half") {
        out.h2Cat = cat;
        out.h2Note = txt;
      } else if (label === "full day") {
        out.fdCat = cat;
        out.fdNote = txt;
      }
    }

    if (!matched) {
      COLON_RE.lastIndex = 0;
      let c: RegExpExecArray | null;
      while ((c = COLON_RE.exec(raw)) !== null) {
        matched = true;
        const label = c[1].toLowerCase();
        const txt = c[2].trim();
        if (label === "1st half") {
          out.h1Note = txt;
          if (fallbackCategory) out.h1Cat = fallbackCategory;
        } else if (label === "2nd half") {
          out.h2Note = txt;
          if (fallbackCategory) out.h2Cat = fallbackCategory;
        } else if (label === "full day") {
          out.fdNote = txt;
          if (fallbackCategory) out.fdCat = fallbackCategory;
        }
      }
    }
  }

  // Legacy fallback: read first_half_log / second_half_log directly
  if (!matched) {
    const f1 = String(firstHalfLog || "").trim();
    const f2 = String(secondHalfLog || "").trim();
    if (f1) {
      out.h1Note = f1;
      if (fallbackCategory) out.h1Cat = fallbackCategory;
    }
    if (f2) {
      out.h2Note = f2;
      if (fallbackCategory) out.h2Cat = fallbackCategory;
    }
    if (!f1 && !f2 && raw) {
      out.fdNote = raw;
      if (fallbackCategory) out.fdCat = fallbackCategory;
    }
  }

  return out;
}

/**
 * Formats active sessions (only sessions with non-empty Note text are included).
 */
export function formatSessionNotes(input: ParsedSessionNotes): {
  combined: string;
  firstHalfLog: string | null;
  secondHalfLog: string | null;
  primaryCat: string;
  summaryText: string;
  hasHalf: boolean;
  hasFull: boolean;
  hasConflict: boolean;
} {
  const h1 = String(input.h1Note || "").trim();
  const h2 = String(input.h2Note || "").trim();
  const fd = String(input.fdNote || "").trim();
  const c1 = String(input.h1Cat || "").trim();
  const c2 = String(input.h2Cat || "").trim();
  const c3 = String(input.fdCat || "").trim();

  const hasHalf = Boolean(h1 || h2);
  const hasFull = Boolean(fd);
  const hasConflict = hasHalf && hasFull;

  const parts: string[] = [];
  if (h1) parts.push(`[1st Half · ${c1 || "Other"}] ${h1}`);
  if (h2) parts.push(`[2nd Half · ${c2 || "Other"}] ${h2}`);
  if (fd) parts.push(`[Full Day · ${c3 || "Other"}] ${fd}`);

  const primaryCat = (h1 ? c1 : h2 ? c2 : c3) || "Other";
  const summaryText = (fd || h1 || h2).slice(0, 80);

  return {
    combined: parts.join(" | ").slice(0, 2000),
    firstHalfLog: hasFull && !hasHalf ? fd : h1 || null,
    secondHalfLog: hasFull && !hasHalf ? fd : h2 || null,
    primaryCat,
    summaryText,
    hasHalf,
    hasFull,
    hasConflict,
  };
}

export const LEAVE_SESSION_TEXT = {
  h1: "1st Half Leave",
  h2: "2nd Half Leave",
  fd: "Full Day Leave",
} as const;

export function isLeaveSession(cat?: string | null, note?: string | null): boolean {
  const c = String(cat || "").trim().toLowerCase();
  const n = String(note || "").trim().toLowerCase();
  if (c === "leave") return true;
  return n === "1st half leave" || n === "2nd half leave" || n === "full day leave";
}

/**
 * Display helper for compact cell text: returns clean "Category: note" or "—".
 */
export function formatSessionCell(cat: string, note: string): string {
  const n = note.trim();
  if (!n) return "—";
  const c = cat.trim();
  return c ? `${c} · ${n}` : n;
}
