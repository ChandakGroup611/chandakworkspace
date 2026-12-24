const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DIGEST_ID_RE = /^dmac-digest-\d{4}-\d{2}-\d{2}-/i;
const MESSENGER_ID_RE = /^#messenger:/i;

export type CanonicalModuleKey =
  | "tasks"
  | "workspaces"
  | "tickets"
  | "requirements"
  | "designs"
  | "meets"
  | "vehicles"
  | "amc"
  | "budget"
  | "audit"
  | "messenger"
  | "system";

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
  resolved_entity_code?: string | null;
  resolved_location?: string | null;
  priority_level?: string | null;
}

export interface ModuleStyleSpec {
  label: string;
  shortLabel: string;
  borderAccent: string;
  pillClass: string;
  iconBoxClass: string;
  dotClass: string;
}

export interface FormattedNotificationView {
  moduleKey: CanonicalModuleKey;
  moduleLabel: string;
  actionLabel: string;
  title: string;
  location: string | null;
  actionDetail: string | null;
  remark: string | null;
  detailsText: string | null;
  badgeCode: string | null;
  actorLabel: string;
  redirectPath: string | null;
  style: ModuleStyleSpec;
}

export const MODULE_STYLE_MAP: Record<CanonicalModuleKey, ModuleStyleSpec> = {
  tasks: {
    label: "Task Workflow",
    shortLabel: "Tasks",
    borderAccent: "border-l-indigo-500",
    pillClass: "bg-indigo-50 text-indigo-700 border-indigo-200 dark:bg-indigo-500/15 dark:text-indigo-300 dark:border-indigo-500/30",
    iconBoxClass: "bg-indigo-50 text-indigo-600 border-indigo-200/80 dark:bg-indigo-500/15 dark:text-indigo-300 dark:border-indigo-500/30",
    dotClass: "bg-indigo-500",
  },
  workspaces: {
    label: "Workspaces",
    shortLabel: "Workspaces",
    borderAccent: "border-l-violet-500",
    pillClass: "bg-violet-50 text-violet-700 border-violet-200 dark:bg-violet-500/15 dark:text-violet-300 dark:border-violet-500/30",
    iconBoxClass: "bg-violet-50 text-violet-600 border-violet-200/80 dark:bg-violet-500/15 dark:text-violet-300 dark:border-violet-500/30",
    dotClass: "bg-violet-500",
  },
  tickets: {
    label: "Tickets",
    shortLabel: "Tickets",
    borderAccent: "border-l-sky-500",
    pillClass: "bg-sky-50 text-sky-700 border-sky-200 dark:bg-sky-500/15 dark:text-sky-300 dark:border-sky-500/30",
    iconBoxClass: "bg-sky-50 text-sky-600 border-sky-200/80 dark:bg-sky-500/15 dark:text-sky-300 dark:border-sky-500/30",
    dotClass: "bg-sky-500",
  },
  requirements: {
    label: "Requirements",
    shortLabel: "Requirements",
    borderAccent: "border-l-emerald-500",
    pillClass: "bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-500/15 dark:text-emerald-300 dark:border-emerald-500/30",
    iconBoxClass: "bg-emerald-50 text-emerald-600 border-emerald-200/80 dark:bg-emerald-500/15 dark:text-emerald-300 dark:border-emerald-500/30",
    dotClass: "bg-emerald-500",
  },
  designs: {
    label: "Design Tracking",
    shortLabel: "Design",
    borderAccent: "border-l-amber-500",
    pillClass: "bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-500/15 dark:text-amber-300 dark:border-amber-500/30",
    iconBoxClass: "bg-amber-50 text-amber-700 border-amber-200/80 dark:bg-amber-500/15 dark:text-amber-300 dark:border-amber-500/30",
    dotClass: "bg-amber-500",
  },
  meets: {
    label: "Chandak Meet",
    shortLabel: "Meet",
    borderAccent: "border-l-fuchsia-500",
    pillClass: "bg-fuchsia-50 text-fuchsia-700 border-fuchsia-200 dark:bg-fuchsia-500/15 dark:text-fuchsia-300 dark:border-fuchsia-500/30",
    iconBoxClass: "bg-fuchsia-50 text-fuchsia-600 border-fuchsia-200/80 dark:bg-fuchsia-500/15 dark:text-fuchsia-300 dark:border-fuchsia-500/30",
    dotClass: "bg-fuchsia-500",
  },
  vehicles: {
    label: "Vehicle Desk",
    shortLabel: "Vehicle",
    borderAccent: "border-l-cyan-500",
    pillClass: "bg-cyan-50 text-cyan-700 border-cyan-200 dark:bg-cyan-500/15 dark:text-cyan-300 dark:border-cyan-500/30",
    iconBoxClass: "bg-cyan-50 text-cyan-600 border-cyan-200/80 dark:bg-cyan-500/15 dark:text-cyan-300 dark:border-cyan-500/30",
    dotClass: "bg-cyan-500",
  },
  amc: {
    label: "AMC & Subscriptions",
    shortLabel: "AMC",
    borderAccent: "border-l-teal-500",
    pillClass: "bg-teal-50 text-teal-700 border-teal-200 dark:bg-teal-500/15 dark:text-teal-300 dark:border-teal-500/30",
    iconBoxClass: "bg-teal-50 text-teal-600 border-teal-200/80 dark:bg-teal-500/15 dark:text-teal-300 dark:border-teal-500/30",
    dotClass: "bg-teal-500",
  },
  budget: {
    label: "Org Budget",
    shortLabel: "Budget",
    borderAccent: "border-l-green-600",
    pillClass: "bg-green-50 text-green-700 border-green-200 dark:bg-green-500/15 dark:text-green-300 dark:border-green-500/30",
    iconBoxClass: "bg-green-50 text-green-600 border-green-200/80 dark:bg-green-500/15 dark:text-green-300 dark:border-green-500/30",
    dotClass: "bg-green-600",
  },
  audit: {
    label: "Audit Lens",
    shortLabel: "Audit",
    borderAccent: "border-l-orange-500",
    pillClass: "bg-orange-50 text-orange-700 border-orange-200 dark:bg-orange-500/15 dark:text-orange-300 dark:border-orange-500/30",
    iconBoxClass: "bg-orange-50 text-orange-600 border-orange-200/80 dark:bg-orange-500/15 dark:text-orange-300 dark:border-orange-500/30",
    dotClass: "bg-orange-500",
  },
  messenger: {
    label: "Messenger",
    shortLabel: "Messenger",
    borderAccent: "border-l-blue-500",
    pillClass: "bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-500/15 dark:text-blue-300 dark:border-blue-500/30",
    iconBoxClass: "bg-blue-50 text-blue-600 border-blue-200/80 dark:bg-blue-500/15 dark:text-blue-300 dark:border-blue-500/30",
    dotClass: "bg-blue-500",
  },
  system: {
    label: "System & Masters",
    shortLabel: "System",
    borderAccent: "border-l-slate-400",
    pillClass: "bg-sunken text-subtle border-border",
    iconBoxClass: "bg-sunken text-subtle border-border",
    dotClass: "bg-slate-400",
  },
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
  return String(raw || "")
    .replace(/<br\s*\/?>/gi, " · ")
    .replace(/<[^>]+>/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

export function humanizeActionType(actionType: string | null | undefined, moduleLabel: string): string {
  const clean = String(actionType || "")
    .replace(/_/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!clean || clean.toLowerCase() === "notification") return `${moduleLabel} Update`;
  return clean.replace(/\b\w/g, (c) => c.toUpperCase());
}

export function resolveModuleKey(item: RawNotificationLike): CanonicalModuleKey {
  const rawMod = String(item.module || "").trim().toLowerCase();
  const rawType = String(item.entity_type || "").trim().toLowerCase();
  const rawEntityId = String(item.entity_id || "").trim();
  const rawRedirect = String(item.redirect_url || "").trim().toLowerCase();
  const payloadType = String(item.payload?.type || "").trim().toLowerCase();

  if (
    MESSENGER_ID_RE.test(rawEntityId) ||
    rawRedirect.includes("#messenger:") ||
    rawMod.includes("messenger") ||
    rawType === "messenger"
  ) {
    return "messenger";
  }
  if (
    rawMod.includes("requirement") ||
    rawType === "requirement" ||
    payloadType.includes("requirement") ||
    rawRedirect.includes("/requirements")
  ) {
    return "requirements";
  }
  if (
    rawMod.includes("ticket") ||
    rawType === "ticket" ||
    payloadType.includes("ticket") ||
    rawRedirect.includes("/tickets")
  ) {
    return "tickets";
  }
  if (
    DIGEST_ID_RE.test(rawEntityId) ||
    rawMod.includes("design") ||
    rawMod.includes("dmac") ||
    rawMod.includes("dms") ||
    rawType.includes("drawing") ||
    rawType === "design" ||
    rawRedirect.includes("/design")
  ) {
    return "designs";
  }
  if (
    rawMod.includes("workspace") ||
    rawType === "workspace" ||
    (rawRedirect.includes("/workspaces") && !rawRedirect.includes("task=") && !rawRedirect.includes("/tasks/"))
  ) {
    return "workspaces";
  }
  if (rawMod.includes("meet") || rawType === "meet" || rawRedirect.includes("/meet")) {
    return "meets";
  }
  if (rawMod.includes("vehicle") || rawMod.includes("fleet") || rawType === "vehicle" || rawRedirect.includes("/vehicle")) {
    return "vehicles";
  }
  if (rawMod.includes("amc") || rawType === "amc" || rawRedirect.includes("/amc")) {
    return "amc";
  }
  if (rawMod.includes("budget") || rawType === "budget" || rawRedirect.includes("/budget")) {
    return "budget";
  }
  if (rawMod.includes("audit") || rawType === "audit" || rawRedirect.includes("/audit")) {
    return "audit";
  }
  if (rawMod.includes("master") || rawMod.includes("system") || rawRedirect.includes("/masters")) {
    return "system";
  }
  return "tasks";
}

export function resolveModuleLabel(item: RawNotificationLike): string {
  return MODULE_STYLE_MAP[resolveModuleKey(item)].label;
}

export function normalizeNotificationRedirect(raw: string | null | undefined): string | null {
  const s = String(raw || "").trim();
  if (!s) return null;
  const cleaned = s.replace(/^https?:\/\/(chandakgroup\.tech|localhost:\d+)/i, "");
  return cleaned || "/";
}

function stripRedundantTitlePrefix(rawTitle: string): string {
  // Turn "Task Status Changed: Absence of vendor..." -> "Absence of vendor..."
  const colonMatch = /^(Task|Workspace|Ticket|Requirement|Design|Meet|Vehicle|AMC|Budget|Audit)\s+[^:]{2,40}:\s+(.+)$/i.exec(rawTitle);
  if (colonMatch && colonMatch[2]?.trim()) {
    return colonMatch[2].trim();
  }
  return rawTitle;
}

/**
 * Formats any notification row (legacy or enriched) into clear, structured UI metadata:
 * module badge & color, action badge, exact reference code, entity title, location,
 * transition/change summary, remarks, expandable extra details, actor, and normalized route.
 */
export function formatNotificationDisplay(item: RawNotificationLike): FormattedNotificationView {
  const payload = item.payload && typeof item.payload === "object" ? item.payload : {};
  const moduleKey = resolveModuleKey(item);
  const style = MODULE_STYLE_MAP[moduleKey];
  const moduleLabel = style.label;
  const actionLabel = humanizeActionType(item.action_type, moduleLabel);

  const explicitTitle = cleanNotificationText(payload.title);
  const resolvedLabel = cleanNotificationText(item.resolved_entity_label || payload.entity_label);
  const candidateCode = cleanNotificationText(
    item.resolved_entity_code ||
      payload.entity_code ||
      payload.drawing_number ||
      payload.task_code ||
      payload.ticket_no ||
      payload.req_code
  );

  let badgeCode: string | null = null;
  if (candidateCode && !isOpaqueBackendCode(candidateCode)) {
    if (!(moduleKey === "tasks" && candidateCode.startsWith("SWS-"))) {
      badgeCode = candidateCode;
    }
  } else if (item.entity_id && !isOpaqueBackendCode(item.entity_id)) {
    const eid = String(item.entity_id).trim();
    if (!(moduleKey === "tasks" && eid.startsWith("SWS-"))) {
      badgeCode = eid;
    }
  }

  let title = "";
  if (resolvedLabel && !isOpaqueBackendCode(resolvedLabel)) {
    title = resolvedLabel;
  } else if (explicitTitle && !isOpaqueBackendCode(explicitTitle)) {
    title = stripRedundantTitlePrefix(explicitTitle);
  } else if (DIGEST_ID_RE.test(String(item.entity_id || ""))) {
    title = "Design Daily Digest";
  } else if (MESSENGER_ID_RE.test(String(item.entity_id || "")) || moduleKey === "messenger") {
    title =
      item.actor_name && item.actor_name !== "System"
        ? `Message from ${item.actor_name}`
        : "New direct message";
  } else {
    title = actionLabel;
  }

  if (badgeCode && title.toLowerCase().includes(badgeCode.toLowerCase())) {
    badgeCode = null;
  }

  const location = cleanNotificationText(item.resolved_location || payload.location) || null;

  const rawTransition = cleanNotificationText(payload.status_transition);
  const rawActionDetail = cleanNotificationText(payload.action_detail);
  const actionDetail =
    rawActionDetail ||
    (rawTransition ? `Status: ${rawTransition}` : null);

  const rawRemark = cleanNotificationText(payload.remarks || payload.remark);
  let rawMessage = cleanNotificationText(payload.message);
  if (rawMessage.startsWith("{") && (rawMessage.includes("callRoomId") || rawMessage.includes("meetUrl"))) {
    rawMessage = "Incoming video call / Chandak Meet invitation";
  }
  const rawDesc = cleanNotificationText(payload.description);

  // Separate explicit remark vs summary message vs deeper details
  let remark: string | null = rawRemark || null;
  let detailsText: string | null = null;

  if (!remark && rawMessage && rawMessage.toLowerCase() !== title.toLowerCase()) {
    const looksLikeStatusMsg = /status changed from|has been assigned to|mentioned you in|has been marked as|completely signed off|incoming video call/i.test(rawMessage);
    if (!looksLikeStatusMsg && item.action_type?.includes("status")) {
      remark = rawMessage;
    } else {
      detailsText = rawMessage;
    }
  }

  if (rawDesc && rawDesc.toLowerCase() !== (remark || "").toLowerCase() && rawDesc.toLowerCase() !== (detailsText || "").toLowerCase()) {
    detailsText = detailsText ? `${detailsText} · ${rawDesc}` : rawDesc;
  }

  if (
    !detailsText &&
    rawMessage &&
    rawMessage.toLowerCase() !== (remark || "").toLowerCase() &&
    rawMessage.toLowerCase() !== title.toLowerCase()
  ) {
    detailsText = rawMessage;
  }

  let actorLabel = cleanNotificationText(item.actor_name || payload.changed_by || item.actor) || "System";
  if (actorLabel === "System" && explicitTitle) {
    const fromMatch = /(?:Message from|mentioned .+ by)\s+(.+)$/i.exec(explicitTitle);
    if (fromMatch && fromMatch[1]?.trim()) {
      actorLabel = fromMatch[1].trim();
    }
  }

  return {
    moduleKey,
    moduleLabel,
    actionLabel,
    title,
    location: location && location.toLowerCase() !== title.toLowerCase() ? location : null,
    actionDetail,
    remark,
    detailsText,
    badgeCode,
    actorLabel,
    redirectPath: normalizeNotificationRedirect(item.redirect_url),
    style,
  };
}
