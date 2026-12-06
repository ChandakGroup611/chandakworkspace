import type { TrackerItemRow } from "@/lib/actions/meet/tracker";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export function fmtShortDate(iso: string | null | undefined): string {
  if (!iso) return "—";
  const parts = iso.slice(0, 10).split("-");
  if (parts.length !== 3) return iso;
  const [y, m, d] = parts;
  const mon = MONTHS[Math.max(0, Number(m) - 1)] || m;
  return `${d}-${mon}-${y.slice(-2)}`;
}

export function todayIsoLocal(): string {
  return new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
}

export function diffDays(fromIso: string | null | undefined, toIso: string | null | undefined): number | null {
  if (!fromIso || !toIso) return null;
  const a = new Date(`${fromIso.slice(0, 10)}T00:00:00Z`).getTime();
  const b = new Date(`${toIso.slice(0, 10)}T00:00:00Z`).getTime();
  if (Number.isNaN(a) || Number.isNaN(b)) return null;
  return Math.round((b - a) / 86400000);
}

export function isItemClosed(item: Pick<TrackerItemRow, "statusCode" | "impactCode">): boolean {
  return item.statusCode === "CLOSED" || item.impactCode === "CLOSED";
}

export function isItemOverdue(item: TrackerItemRow, todayIso = todayIsoLocal()): boolean {
  if (isItemClosed(item)) return false;
  if (item.targetMode !== "DATE" || !item.currentTargetDate) return false;
  return item.currentTargetDate.slice(0, 10) < todayIso;
}

export function getImpactBadgeTone(impactCode: string, statusCode?: string): {
  label: string;
  pillClass: string;
  dotColor: string;
} {
  if (statusCode === "CLOSED" || impactCode === "CLOSED") {
    return {
      label: "Closed",
      pillClass: "border-success-border bg-success-soft text-success-text",
      dotColor: "#00B050",
    };
  }
  if (impactCode === "HIGH") {
    return {
      label: "High Impact",
      pillClass: "border-danger-border bg-danger-soft text-danger-text",
      dotColor: "#DC2626",
    };
  }
  if (impactCode === "MEDIUM") {
    return {
      label: "Medium",
      pillClass: "border-warning-border bg-warning-soft text-warning-text",
      dotColor: "#D97706",
    };
  }
  return {
    label: "Low",
    pillClass: "border-info-border bg-info-soft text-info-text",
    dotColor: "#2563EB",
  };
}

export function getStatusBadgeTone(statusCode: string): {
  label: string;
  pillClass: string;
} {
  switch (statusCode) {
    case "CLOSED":
      return { label: "Closed", pillClass: "border-success-border bg-success-soft text-success-text" };
    case "IN_PROGRESS":
      return { label: "In Progress", pillClass: "border-info-border bg-info-soft text-info-text" };
    case "ON_HOLD":
      return { label: "On Hold", pillClass: "border-warning-border bg-warning-soft text-warning-text" };
    case "COMPLETED":
      return { label: "Completed", pillClass: "border-success-border bg-success-soft text-success-text" };
    default:
      return { label: "Open", pillClass: "border-border bg-sunken text-foreground" };
  }
}

export function getTargetModeLabel(mode: TrackerItemRow["targetMode"]): string {
  if (mode === "ACTION") return "Action";
  if (mode === "INFO_ACTION") return "Info & Action";
  if (mode === "TBD") return "TBD";
  return "";
}

export function downloadBase64File(base64: string, fileName: string, mimeType: string) {
  const byteChars = atob(base64);
  const bytes = new Uint8Array(byteChars.length);
  for (let i = 0; i < byteChars.length; i += 1) {
    bytes[i] = byteChars.charCodeAt(i);
  }
  const blob = new Blob([bytes], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}
