/**
 * A dashboard as it goes into a file: the same cards, tables and bars the screen shows, without the
 * filters and buttons. One layout is drawn for PDF and PowerPoint, and one for Excel.
 */

export interface ExportText {
  text: string;
  bold?: boolean;
  /** Hex colour with "#". */
  color?: string;
  strike?: boolean;
  /** Smaller text. */
  small?: boolean;
}
/** A cell is one line of text, or several with their own look. */
export type ExportCell = string | ExportText[] | ExportTrack;
/** Bars on a scale from 0 to 100, as in the timeline. */
export interface ExportTrack {
  bars: { from: number; to: number; color: string }[];
  thin?: boolean;
}
export const isTrack = (c: ExportCell): c is ExportTrack => typeof c === "object" && !Array.isArray(c);
export const cellLines = (c: ExportCell): ExportText[] => (isTrack(c) ? [] : typeof c === "string" ? [{ text: c }] : c);

export interface ExportColumn {
  header: string;
  /** Share of the width against the other columns. */
  width: number;
  align?: "left" | "right" | "center";
}
export interface ExportSection {
  title?: string;
  note?: string;
  columns: ExportColumn[];
  rows: { cells: ExportCell[]; indent?: boolean; shade?: boolean }[];
  /** Dates over the timeline column, 0 to 100. */
  ticks?: { label: string; pct: number }[];
  /** A line through the timeline column. */
  today?: { pct: number } | null;
  empty: string;
  /** Two half sections in a row stand side by side, as on the Dashboard. */
  half?: boolean;
}
export interface ExportCard {
  value: string;
  label: string;
  detail?: string;
  late?: boolean;
}
export interface ExportTheme {
  accent: string;
  head: string;
  ink: string;
  soft: string;
  line: string;
  late: string;
  track: string;
  shade: string;
  now: string;
}
export interface ExportDoc {
  /** Without the extension. */
  fileName: string;
  title: string;
  /** Under the title: project, period and the filters that were on. */
  lines: string[];
  footer: string;
  cards: ExportCard[];
  sections: ExportSection[];
  theme: ExportTheme;
}

/** The mailed dashboard's light colours. */
export const MAIL_THEME: ExportTheme = { accent: "#C19648", head: "#F4EEE2", ink: "#2C3337", soft: "#5C5447", line: "#E3D8C4", late: "#9A3A22", track: "#F1E9DA", shade: "#FBF9F4", now: "#C1964A" };
/** The app's colours. */
export const APP_THEME: ExportTheme = { accent: "#702963", head: "#F1F3F6", ink: "#1F2937", soft: "#5B6472", line: "#DDE1E7", late: "#B42318", track: "#EEF0F4", shade: "#F8F9FB", now: "#702963" };

/** Bars of the mailed timeline, as on that page. */
export const MAIL_BARS = { milestone: "#2D3438", stage: "#A08A62" };
/** The Dashboard's tones. A file can't read the app's colour tokens, so they are written out here. */
export const APP_TONES: Record<string, string> = { info: "#2563EB", warning: "#D97706", primary: APP_THEME.accent, danger: "#DC2626", success: "#16A34A", neutral: APP_THEME.soft, quiet: "#9CA3AF" };

export const safeFileName = (parts: string[]) =>
  parts
    .join("-")
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 100) || "liaison-report";
