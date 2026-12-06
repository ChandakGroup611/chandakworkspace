const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DIGEST_ID_RE = /^dmac-digest-\d{4}-\d{2}-\d{2}-/i;
const MESSENGER_ID_RE = /^#messenger:/i;

export interface RawNotificationLike {
  entity_type?: string | null;
  entity_id?: string | null;
  module?: string | null;
  action_type?: string | null;
  actor?: string | null;
  actor_name?: string | null;
  redirect_url?: string | null;
  payload?: Record<string, any> | null;
  resolved_entity_label?: string | null;
}

export interface FormattedNotificationView {
  title: string;
  message: string;
  moduleLabel: string;
  badgeCode: string | null;
  actorLabel: string;
}

const MODULE_LABELS: Record<string, string> = {
  tasks: "Task Workflow",
  task: "Task Workflow",
  workspaces: "Workspaces",
  workspace: "Workspaces",
  tickets: "Tickets",
  ticket: "Tickets",
  requirements: "Requirements",
  requirement: "Requirements",
  designs: "Design Tracking",
  design: "Design Tracking",
  dmac: "Design Tracking",
  dms: "Design DMS",
  messenger: "Messenger",
  chandak_messenger: "Messenger",
  vehicle: "Vehicle Desk",
  vehicles: "Vehicle Desk",
  budget: "Org Budget",
  org_budget: "Org Budget",
  amc: "AMC",
  meet: "Chandak Meet",
  audit: "Audit Lens",
};

export function isOpaqueBackendCode(value: string | null | undefined): boolean {
  const s = String(value || "").trim();
  if (!s) return true;
  if (s.toUpperCase() === "SYS" || s.toUpperCase() === "SYSTEM" || s.toUpperCase() === "CHAT") {
    return true;
  }
  if (UUID_RE.test(s)) return true;
  if (DIGEST_ID_RE.test(s)) return true;
  if (MESSENGER_ID_RE.test(s)) return true;
  return false;
}

export function cleanNotificationText(raw: string | null | undefined): string {
  const s = String(raw || "")
    .replace(/<br\s*\/?>/gi, " · ")
    .replace(/<[^>]+>/g, "")
    .replace(/\s+/g, " ")
    .trim();
  return s;
}

function humanizeAction(actionType: string | null | undefined, moduleLabel: string): string {
  const clean = String(actionType || "")
    .replace(/_/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!clean) return `${moduleLabel} Update`;
  return clean.replace(/\b\w/g, (c) => c.toUpperCase());
}

export function resolveModuleLabel(item: RawNotificationLike): string {
  const rawMod = String(item.module || "").trim().toLowerCase();
  const rawEntityId = String(item.entity_id || "").trim();
  const rawRedirect = String(item.redirect_url || "").trim();

  if (
    MESSENGER_ID_RE.test(rawEntityId) ||
    rawRedirect.includes("#messenger:") ||
    rawMod.includes("messenger")
  ) {
    return "Messenger";
  }
  if (DIGEST_ID_RE.test(rawEntityId) || rawRedirect.startsWith("/design")) {
    return "Design Tracking";
  }
  if (MODULE_LABELS[rawMod]) {
    return MODULE_LABELS[rawMod];
  }
  if (!rawMod) return "Workspace";
  return rawMod.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

/**
 * Formats any queued notification row (legacy or enriched) into human-readable UI text,
 * never leaking raw backend UUIDs, digest keys, or `#messenger:<uuid>` anchors as titles.
 */
export function formatNotificationDisplay(item: RawNotificationLike): FormattedNotificationView {
  const payload = item.payload && typeof item.payload === "object" ? item.payload : {};
  const moduleLabel = resolveModuleLabel(item);

  const explicitTitle = cleanNotificationText(payload.title);
  const resolvedLabel = cleanNotificationText(item.resolved_entity_label || payload.entity_label);
  const payloadCode = cleanNotificationText(
    payload.entity_code || payload.drawing_number || payload.task_code || payload.ticket_no
  );

  let badgeCode: string | null = null;
  if (payloadCode && !isOpaqueBackendCode(payloadCode)) {
    badgeCode = payloadCode;
  } else if (item.entity_id && !isOpaqueBackendCode(item.entity_id)) {
    badgeCode = String(item.entity_id).trim();
  }

  let title = "";
  if (explicitTitle && !isOpaqueBackendCode(explicitTitle)) {
    title = explicitTitle;
  } else if (DIGEST_ID_RE.test(String(item.entity_id || ""))) {
    title = "Design Daily Digest";
  } else if (MESSENGER_ID_RE.test(String(item.entity_id || "")) || moduleLabel === "Messenger") {
    title =
      item.actor_name && item.actor_name !== "System"
        ? `Message from ${item.actor_name}`
        : "New Direct Message";
  } else if (resolvedLabel) {
    const actionLabel = humanizeAction(item.action_type, moduleLabel);
    title = resolvedLabel.toLowerCase() === actionLabel.toLowerCase()
      ? resolvedLabel
      : `${actionLabel} · ${resolvedLabel}`;
  } else {
    title = humanizeAction(item.action_type, moduleLabel);
  }

  // Avoid repeating identical code right beside a title that already embeds it
  if (badgeCode && title.toLowerCase().includes(badgeCode.toLowerCase())) {
    badgeCode = null;
  }

  const rawMessage =
    payload.message ||
    payload.remarks ||
    payload.description ||
    "";
  const cleanedMessage = cleanNotificationText(rawMessage);
  const message =
    cleanedMessage && cleanedMessage.toLowerCase() !== title.toLowerCase()
      ? cleanedMessage
      : cleanedMessage || `${moduleLabel} activity recorded.`;

  const actorLabel = cleanNotificationText(item.actor_name || item.actor) || "System";

  return {
    title,
    message,
    moduleLabel,
    badgeCode,
    actorLabel,
  };
}
