// Status names (owner's decision, 7 Dec 2026: "keep Drawing"). The workflow writes both the
// DRAWING_* and DESIGN_* codes, so the codes stay; on screen each pair shows one name, and a
// status filter on either name finds both codes.
export const STATUS_ALIAS: Record<string, string> = {
  DESIGN_RECEIVED: "DRAWING_RECEIVED",
  DESIGN_ACCEPTED: "DRAWING_COORDINATION_COMPLETED",
};
const STATUS_LABEL: Record<string, string> = {
  DRAWING_RECEIVED: "Drawing received",
  DRAWING_COORDINATION_COMPLETED: "Drawing coordination completed",
};
export const canonicalStatus = (code: string) => STATUS_ALIAS[code] || code;
export const statusLabel = (code: string, name?: string | null) => STATUS_LABEL[canonicalStatus(code)] || name || code;
