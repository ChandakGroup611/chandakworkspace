"use server";
import { getCachedUser } from "@/lib/auth/cached-user";

import { createClient } from "@/utils/supabase/server";
import { supabaseAdmin } from "@/lib/supabase/service_role";
import { cookies } from "next/headers";

/**
 * Enterprise Notification & Webhook Engine
 */

export async function fetchUnreadNotifications() {
  const cookieStore = await cookies();
  const supabase = createClient(cookieStore);
  
  const { data: userData } = await supabase.auth.getUser();
  if (!userData.user) return [];

  const { data, error } = await supabase
    .from("task_notifications")
    .select("*")
    .eq("user_id", userData.user.id)
    .eq("is_read", false)
    .order("created_at", { ascending: false })
    .limit(100);

  if (error) {
    console.error("Error fetching notifications:", error);
    return [];
  }
  return data || [];
}

export async function markNotificationAsRead(notificationId: string) {
  const cookieStore = await cookies();
  const supabase = createClient(cookieStore);
  
  const { error } = await supabase
    .from("task_notifications")
    .update({ is_read: true })
    .eq("id", notificationId);

  if (error) throw new Error("Failed to mark notification as read");
}

export async function deleteNotification(notificationId: string) {
  const cookieStore = await cookies();
  const supabase = createClient(cookieStore);
  
  const { user } = await getCachedUser();
  if (!user) throw new Error("Unauthorized");

  // Use admin client to bypass RLS, but enforce user_id match for security
  const { error } = await supabaseAdmin
    .from("task_notifications")
    .delete()
    .eq("id", notificationId)
    .eq("user_id", user.id);

  if (error) {
    console.error("Failed to delete notification:", error);
    throw new Error("Failed to delete notification");
  }
}

const UUID_STR_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function normalizeRedirectPath(raw: string | null | undefined): string | null {
  const s = String(raw || "").trim();
  if (!s) return null;
  const cleaned = s.replace(/^https?:\/\/(chandakgroup\.tech|localhost:\d+)/i, "");
  return cleaned || "/";
}

function classifyCanonicalModuleKey(row: {
  module?: string | null;
  entity_type?: string | null;
  redirect_url?: string | null;
  entity_id?: string | null;
  payload?: Record<string, any> | null;
}): string {
  const mod = String(row.module || "").trim().toLowerCase();
  const etype = String(row.entity_type || "").trim().toLowerCase();
  const url = String(row.redirect_url || "").trim().toLowerCase();
  const eid = String(row.entity_id || "").trim().toLowerCase();
  const ptype = String(row.payload?.type || "").trim().toLowerCase();

  if (mod.includes("messenger") || etype === "messenger" || url.includes("#messenger:") || eid.startsWith("#messenger:")) {
    return "messenger";
  }
  if (mod.includes("requirement") || etype === "requirement" || ptype.includes("requirement") || url.includes("/requirements")) {
    return "requirements";
  }
  if (mod.includes("ticket") || etype === "ticket" || ptype.includes("ticket") || url.includes("/tickets")) {
    return "tickets";
  }
  if (mod.includes("design") || mod.includes("dmac") || mod.includes("dms") || etype.includes("drawing") || etype === "design" || eid.startsWith("dmac-") || url.includes("/design")) {
    return "designs";
  }
  if (mod.includes("workspace") || etype === "workspace" || (url.includes("/workspaces") && !url.includes("task=") && !url.includes("/tasks/"))) {
    return "workspaces";
  }
  if (mod.includes("meet") || etype === "meet" || url.includes("/meet")) {
    return "meets";
  }
  if (mod.includes("vehicle") || mod.includes("fleet") || etype === "vehicle" || url.includes("/vehicle")) {
    return "vehicles";
  }
  if (mod.includes("amc") || etype === "amc" || url.includes("/amc")) {
    return "amc";
  }
  if (mod.includes("budget") || etype === "budget" || url.includes("/budget")) {
    return "budget";
  }
  if (mod.includes("audit") || etype === "audit" || url.includes("/audit")) {
    return "audit";
  }
  if (mod.includes("master") || mod.includes("system") || url.includes("/masters")) {
    return "system";
  }
  return "tasks";
}

function extractUuidFromUrl(url: string | null | undefined, segmentPrefix: string): string | null {
  if (!url) return null;
  const idx = url.indexOf(segmentPrefix);
  if (idx === -1) return null;
  const rest = url.slice(idx + segmentPrefix.length).split(/[?#&/]/)[0];
  return UUID_STR_RE.test(rest) ? rest : null;
}

const NOTIF_RETENTION_DAYS = 30;
const PRUNE_INTERVAL_MS = 6 * 60 * 60 * 1000;
let lastNotifPruneAt = 0;

/**
 * Throttled retention cleanup (at most once every 6 hours per server process):
 * physically removes already-read rows and unread notifications older than 30 days.
 */
function pruneExpiredNotifications(): void {
  const now = Date.now();
  if (now - lastNotifPruneAt < PRUNE_INTERVAL_MS) return;
  lastNotifPruneAt = now;
  const cutoffIso = new Date(now - NOTIF_RETENTION_DAYS * 86400000).toISOString();
  void Promise.all([
    supabaseAdmin.from("notification_queue").delete().eq("is_read", true),
    supabaseAdmin.from("notification_queue").delete().lt("created_at", cutoffIso),
    supabaseAdmin.from("task_notifications").delete().eq("is_read", true),
    supabaseAdmin.from("task_notifications").delete().lt("created_at", cutoffIso),
  ]).catch(() => {});
}

export async function fetchNotificationFeedAction(params?: {
  filter?: "ALL" | "UNREAD" | "CRITICAL";
  moduleFilter?: string;
  offset?: number;
  limit?: number;
}) {
  const cookieStore = await cookies();
  const supabase = createClient(cookieStore);
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return {
      items: [] as any[],
      totalMatching: 0,
      unreadCount: 0,
      criticalCount: 0,
      allCount: 0,
      moduleCounts: {} as Record<string, number>,
      hasMore: false,
    };
  }

  const filter = params?.filter || "UNREAD";
  const moduleFilter = params?.moduleFilter || "ALL";
  const offset = Math.max(0, params?.offset ?? 0);
  const limit = Math.min(Math.max(params?.limit ?? 30, 10), 100);

  const [{ data: profile }, { data: roleRow }] = await Promise.all([
    supabaseAdmin.from("user_master").select("created_at, role:roles(code)").eq("id", user.id).maybeSingle(),
    supabaseAdmin.from("user_master").select("role_id").eq("id", user.id).maybeSingle(),
  ]);

  const roleCode =
    (profile as any)?.role?.code ||
    (Array.isArray((profile as any)?.role) ? (profile as any)?.role[0]?.code : null) ||
    (roleRow?.role_id ? null : null);
  const isSuperAdmin = roleCode === "SUPER_ADMIN";

  const recipientFilter = isSuperAdmin
    ? `target_user_id.eq.${user.id},recipient_id.eq.${user.id},target_user_id.eq.GLOBAL_OPS`
    : `target_user_id.eq.${user.id},recipient_id.eq.${user.id}`;

  const allRows: any[] = [];
  const seenTnIds = new Set<string>();
  pruneExpiredNotifications();

  // Fetch both notification_queue and task_notifications in parallel for a complete unified feed
  let nqMetaQuery = supabaseAdmin
    .from("notification_queue")
    .select("id, module, entity_type, entity_id, redirect_url, priority_level, is_read, created_at, payload")
    .or(recipientFilter)
    .order("created_at", { ascending: false })
    .limit(600);

  let tnMetaQuery = supabaseAdmin
    .from("task_notifications")
    .select("id, title, message, link, is_read, created_at")
    .eq("user_id", user.id)
    .order("created_at", { ascending: false })
    .limit(600);

  if (profile?.created_at) {
    nqMetaQuery = nqMetaQuery.gte("created_at", profile.created_at);
    tnMetaQuery = tnMetaQuery.gte("created_at", profile.created_at);
  }

  const [{ data: nqMetaRows, error: nqErr }, { data: tnMetaRows, error: tnErr }] = await Promise.all([
    nqMetaQuery,
    tnMetaQuery,
  ]);

  if (nqErr) console.error("[fetchNotificationFeedAction] nq fetch failed:", nqErr);
  if (tnErr) console.error("[fetchNotificationFeedAction] tn fetch failed:", tnErr);

  const nqSigMap = new Set<string>();
  for (const r of (nqMetaRows || []) as any[]) {
    if (r.payload?.id) seenTnIds.add(String(r.payload.id));
    const linkNorm = normalizeRedirectPath(r.redirect_url) || "";
    const minBucket = r.created_at ? String(r.created_at).slice(0, 16) : "";
    if (linkNorm) nqSigMap.add(`${linkNorm}|${minBucket}`);
    allRows.push({ ...r, source: "queue" as const });
  }

  const inferTnAction = (title: string): string => {
    const t = title.toLowerCase();
    if (t.includes("status changed")) return "status_changed";
    if (t.includes("assigned") || t.includes("assignment")) return "assigned";
    if (t.includes("signed off")) return "signed_off";
    if (t.includes("approve") || t.includes("approval")) return "approval";
    if (t.includes("message from")) return "message";
    if (t.includes("mentioned")) return "mention";
    if (t.includes("watcher")) return "watcher_added";
    if (t.includes("remark") || t.includes("comment")) return "comment_added";
    return "update";
  };

  for (const tn of (tnMetaRows || []) as any[]) {
    if (seenTnIds.has(String(tn.id))) continue;
    const linkNorm = normalizeRedirectPath(tn.link) || "";
    const minBucket = tn.created_at ? String(tn.created_at).slice(0, 16) : "";
    if (linkNorm && nqSigMap.has(`${linkNorm}|${minBucket}`)) continue;

    const titleStr = String(tn.title || "");
    const isUrgent = /overdue|escalat|critical|sla breach/i.test(`${titleStr} ${tn.message || ""}`);

    allRows.push({
      id: tn.id,
      source: "task_notif" as const,
      entity_type: null,
      entity_id: null,
      module: null,
      action_type: inferTnAction(titleStr),
      actor: "System",
      target_user_id: user.id,
      redirect_url: linkNorm || tn.link || null,
      priority_level: isUrgent ? "CRITICAL" : "MEDIUM",
      is_read: Boolean(tn.is_read),
      created_at: tn.created_at,
      payload: {
        title: tn.title,
        message: tn.message,
      },
    });
  }

  allRows.sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());

  let unreadCount = 0;
  let criticalCount = 0;
  const moduleCounts: Record<string, number> = {};

  const filteredMetaRows: any[] = [];
  for (const r of allRows) {
    const canonicalMod = classifyCanonicalModuleKey(r);
    if (!r.is_read) {
      unreadCount++;
      if (r.priority_level === "CRITICAL") criticalCount++;
    }
    const matchesStatus =
      filter === "UNREAD"
        ? !r.is_read
        : filter === "CRITICAL"
          ? r.priority_level === "CRITICAL"
          : true;

    if (matchesStatus) {
      moduleCounts[canonicalMod] = (moduleCounts[canonicalMod] || 0) + 1;
      if (moduleFilter === "ALL" || moduleFilter === canonicalMod) {
        filteredMetaRows.push(r);
      }
    }
  }

  const pageMeta = filteredMetaRows.slice(offset, offset + limit);
  if (pageMeta.length === 0) {
    return {
      items: [],
      totalMatching: filteredMetaRows.length,
      unreadCount,
      criticalCount,
      allCount: allRows.length,
      moduleCounts,
      hasMore: false,
    };
  }

  const pageQueueIds = pageMeta.filter((m) => m.source === "queue").map((m) => m.id);
  const { data: fullQueueRows } = pageQueueIds.length > 0
    ? await supabaseAdmin.from("notification_queue").select("*").in("id", pageQueueIds)
    : { data: [] as any[] };
  const fullQueueMap = new Map<string, any>((fullQueueRows || []).map((q: any) => [q.id, q]));

  const rawData = pageMeta.map((m) => {
    if (m.source === "queue") {
      const full = fullQueueMap.get(m.id);
      return full ? { ...full, source: "queue" as const } : m;
    }
    return m;
  });

  // Batch enrich actors, tasks, workspaces, tickets, requirements, and drawings
  const actorUuidSet = new Set<string>();
  const taskIdSet = new Set<string>();
  const workspaceIdSet = new Set<string>();
  const ticketIdSet = new Set<string>();
  const reqIdSet = new Set<string>();
  const designIdSet = new Set<string>();

  for (const n of rawData as any[]) {
    if (typeof n.actor === "string" && UUID_STR_RE.test(n.actor)) {
      actorUuidSet.add(n.actor);
    }
    const modKey = classifyCanonicalModuleKey(n);
    const eid = typeof n.entity_id === "string" ? n.entity_id.trim() : "";
    const url = typeof n.redirect_url === "string" ? n.redirect_url.trim() : "";

    const taskUrlId = extractUuidFromUrl(url, "/tasks/");
    const wsUrlId = extractUuidFromUrl(url, "/workspaces/");
    const tkUrlId = extractUuidFromUrl(url, "/tickets/") || extractUuidFromUrl(url, "id=");
    const reqUrlId = extractUuidFromUrl(url, "/requirements/");
    const dsgUrlId = extractUuidFromUrl(url, "/design/");

    if (modKey === "tasks" || modKey === "meets") {
      if (taskUrlId) taskIdSet.add(taskUrlId);
      else if (UUID_STR_RE.test(eid)) taskIdSet.add(eid);
    } else if (modKey === "workspaces") {
      if (wsUrlId) workspaceIdSet.add(wsUrlId);
      else if (UUID_STR_RE.test(eid)) workspaceIdSet.add(eid);
    } else if (modKey === "tickets") {
      if (n.payload?.ticket_id && UUID_STR_RE.test(n.payload.ticket_id)) ticketIdSet.add(n.payload.ticket_id);
      else if (tkUrlId) ticketIdSet.add(tkUrlId);
      else if (UUID_STR_RE.test(eid)) ticketIdSet.add(eid);
    } else if (modKey === "requirements") {
      if (n.payload?.requirement_id && UUID_STR_RE.test(n.payload.requirement_id)) reqIdSet.add(n.payload.requirement_id);
      else if (reqUrlId) reqIdSet.add(reqUrlId);
      else if (UUID_STR_RE.test(eid)) reqIdSet.add(eid);
    } else if (modKey === "designs") {
      if (dsgUrlId) designIdSet.add(dsgUrlId);
      else if (UUID_STR_RE.test(eid)) designIdSet.add(eid);
    }
  }

  const [userRes, tasksRes, taskLogsRes, wsRes, ticketsRes, reqsRes, designsRes] = await Promise.all([
    actorUuidSet.size > 0
      ? supabaseAdmin.from("user_master").select("id, full_name").in("id", Array.from(actorUuidSet))
      : Promise.resolve({ data: [] as any[] }),
    taskIdSet.size > 0
      ? supabaseAdmin
          .from("tasks")
          .select("id, task_code, subject, workspace_id, parent_task_id, workspace:workspaces!tasks_workspace_id_fkey(workspace_name, parent:workspaces!parent_workspace_id(workspace_name)), parent_task:tasks!parent_task_id(subject)")
          .in("id", Array.from(taskIdSet))
      : Promise.resolve({ data: [] as any[] }),
    taskIdSet.size > 0
      ? supabaseAdmin
          .from("task_activity_logs")
          .select("task_id, actor_id, action, created_at, actor:user_master!task_activity_logs_actor_id_fkey(full_name)")
          .in("task_id", Array.from(taskIdSet))
          .order("created_at", { ascending: false })
          .limit(200)
      : Promise.resolve({ data: [] as any[] }),
    workspaceIdSet.size > 0
      ? supabaseAdmin
          .from("workspaces")
          .select("id, workspace_name, workspace_code, parent:workspaces!parent_workspace_id(workspace_name)")
          .in("id", Array.from(workspaceIdSet))
      : Promise.resolve({ data: [] as any[] }),
    ticketIdSet.size > 0
      ? supabaseAdmin
          .from("tickets")
          .select("id, code, title, department:departments(name)")
          .in("id", Array.from(ticketIdSet))
      : Promise.resolve({ data: [] as any[] }),
    reqIdSet.size > 0
      ? supabaseAdmin
          .from("requirements")
          .select("id, code, title, approval_status, department:departments(name)")
          .in("id", Array.from(reqIdSet))
      : Promise.resolve({ data: [] as any[] }),
    designIdSet.size > 0
      ? supabaseAdmin
          .from("dmac_drawings")
          .select("id, drawing_number, title")
          .in("id", Array.from(designIdSet))
      : Promise.resolve({ data: [] as any[] }),
  ]);

  const userMap = new Map<string, string>((userRes.data || []).map((u: any) => [u.id, u.full_name]));
  const taskMap = new Map<string, any>((tasksRes.data || []).map((t: any) => [t.id, t]));
  const taskLogsByTaskId = new Map<string, any[]>();
  for (const l of (taskLogsRes.data || []) as any[]) {
    const arr = taskLogsByTaskId.get(l.task_id) || [];
    arr.push(l);
    taskLogsByTaskId.set(l.task_id, arr);
  }
  const wsMap = new Map<string, any>((wsRes.data || []).map((w: any) => [w.id, w]));
  const ticketMap = new Map<string, any>((ticketsRes.data || []).map((t: any) => [t.id, t]));
  const reqMap = new Map<string, any>((reqsRes.data || []).map((r: any) => [r.id, r]));
  const designMap = new Map<string, any>((designsRes.data || []).map((d: any) => [d.id, d]));

  const items = rawData.map((n: any) => {
    const modKey = classifyCanonicalModuleKey(n);
    const eid = typeof n.entity_id === "string" ? n.entity_id.trim() : "";
    const url = normalizeRedirectPath(n.redirect_url);

    let resolvedLabel: string | undefined = n.payload?.entity_label || undefined;
    let resolvedCode: string | undefined = n.payload?.entity_code || undefined;
    let resolvedLocation: string | undefined = n.payload?.location || undefined;
    let inferredActorName: string | undefined = undefined;

    if (modKey === "tasks" || modKey === "meets") {
      const tid = extractUuidFromUrl(url, "/tasks/") || (UUID_STR_RE.test(eid) ? eid : null);
      const t = tid ? taskMap.get(tid) : null;
      if (t) {
        if (!resolvedLabel && t.subject) resolvedLabel = t.subject;
        if (t.task_code) resolvedCode = t.task_code;
        if (!resolvedLocation) {
          const wsObj = Array.isArray(t.workspace) ? t.workspace[0] : t.workspace;
          const wsParent = wsObj && (Array.isArray(wsObj.parent) ? wsObj.parent[0] : wsObj.parent);
          const pTask = Array.isArray(t.parent_task) ? t.parent_task[0] : t.parent_task;
          const parts = [wsParent?.workspace_name, wsObj?.workspace_name, pTask?.subject].filter(Boolean);
          if (parts.length > 0) resolvedLocation = Array.from(new Set(parts)).join(" › ");
        }
      }
      if (tid && (!n.actor || n.actor === "System")) {
        const logs = taskLogsByTaskId.get(tid) || [];
        const notifTs = n.created_at ? new Date(n.created_at).getTime() : 0;
        const nearLog = logs.find((l: any) => Math.abs(new Date(l.created_at).getTime() - notifTs) < 120000) || logs[0];
        const actorObj = nearLog && (Array.isArray(nearLog.actor) ? nearLog.actor[0] : nearLog.actor);
        if (actorObj?.full_name) inferredActorName = actorObj.full_name;
      }
    } else if (modKey === "workspaces") {
      const wid = extractUuidFromUrl(url, "/workspaces/") || (UUID_STR_RE.test(eid) ? eid : null);
      const w = wid ? wsMap.get(wid) : null;
      if (w) {
        if (!resolvedLabel) resolvedLabel = w.workspace_name;
        if (w.workspace_code) resolvedCode = w.workspace_code;
        if (!resolvedLocation) {
          const wParent = Array.isArray(w.parent) ? w.parent[0] : w.parent;
          if (wParent?.workspace_name) resolvedLocation = wParent.workspace_name;
        }
      }
    } else if (modKey === "tickets") {
      const tkId = n.payload?.ticket_id || extractUuidFromUrl(url, "/tickets/") || (UUID_STR_RE.test(eid) ? eid : null);
      const tk = tkId ? ticketMap.get(tkId) : null;
      if (tk) {
        if (!resolvedLabel) resolvedLabel = tk.title;
        if (tk.code) resolvedCode = tk.code;
        if (!resolvedLocation) {
          const dept = Array.isArray(tk.department) ? tk.department[0] : tk.department;
          if (dept?.name) resolvedLocation = dept.name;
        }
      }
    } else if (modKey === "requirements") {
      const rqId = n.payload?.requirement_id || extractUuidFromUrl(url, "/requirements/") || (UUID_STR_RE.test(eid) ? eid : null);
      const rq = rqId ? reqMap.get(rqId) : null;
      if (rq) {
        if (!resolvedLabel) resolvedLabel = rq.title;
        if (rq.code) resolvedCode = rq.code;
        if (!resolvedLocation) {
          const dept = Array.isArray(rq.department) ? rq.department[0] : rq.department;
          if (dept?.name) resolvedLocation = dept.name;
        }
      }
    } else if (modKey === "designs") {
      const did = extractUuidFromUrl(url, "/design/") || (UUID_STR_RE.test(eid) ? eid : null);
      const d = did ? designMap.get(did) : null;
      if (d) {
        if (!resolvedLabel) resolvedLabel = d.title;
        if (d.drawing_number) resolvedCode = d.drawing_number;
      }
    }

    // Avoid showing sub-workspace SWS-* code as a Task code when task entity_id was SWS-*
    if (modKey === "tasks" && resolvedCode && String(resolvedCode).startsWith("SWS-")) {
      resolvedCode = undefined;
    }

    const actorName =
      n.payload?.changed_by && n.payload.changed_by !== "System"
        ? n.payload.changed_by
        : typeof n.actor === "string" && UUID_STR_RE.test(n.actor)
          ? userMap.get(n.actor) || "System"
          : n.actor && n.actor !== "System"
            ? n.actor
            : inferredActorName || "System";

    return {
      ...n,
      module: modKey,
      redirect_url: url || n.redirect_url,
      actor_name: actorName,
      resolved_entity_label: resolvedLabel,
      resolved_entity_code: resolvedCode,
      resolved_location: resolvedLocation,
    };
  });

  return {
    items,
    totalMatching: filteredMetaRows.length,
    unreadCount,
    criticalCount,
    allCount: allRows.length,
    moduleCounts,
    hasMore: offset + items.length < filteredMetaRows.length,
  };
}

export async function markQueueNotificationReadAction(
  notificationId: string,
  source?: "queue" | "task_notif"
) {
  const cookieStore = await cookies();
  const supabase = createClient(cookieStore);
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) throw new Error("Unauthorized");

  if (source === "task_notif") {
    await supabaseAdmin
      .from("task_notifications")
      .delete()
      .eq("id", notificationId)
      .eq("user_id", user.id);
    return;
  }

  const { data: notif } = await supabaseAdmin
    .from("notification_queue")
    .select("target_user_id, recipient_id, payload")
    .eq("id", notificationId)
    .maybeSingle();

  if (!notif) {
    await supabaseAdmin
      .from("task_notifications")
      .delete()
      .eq("id", notificationId)
      .eq("user_id", user.id);
    return;
  }

  if (
    notif.target_user_id !== user.id &&
    notif.recipient_id !== user.id &&
    notif.target_user_id !== "GLOBAL_OPS"
  ) {
    throw new Error("Unauthorized");
  }

  // Delete immediately on read so the notification tables stay lean.
  await supabaseAdmin.from("notification_queue").delete().eq("id", notificationId);
  if ((notif as any).payload?.id) {
    await supabaseAdmin
      .from("task_notifications")
      .delete()
      .eq("id", (notif as any).payload.id)
      .eq("user_id", user.id);
  }
}

export async function markAllQueueNotificationsReadAction() {
  const cookieStore = await cookies();
  const supabase = createClient(cookieStore);
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) throw new Error("Unauthorized");

  await Promise.all([
    supabaseAdmin
      .from("notification_queue")
      .delete()
      .or(`target_user_id.eq.${user.id},recipient_id.eq.${user.id}`),
    supabaseAdmin
      .from("task_notifications")
      .delete()
      .eq("user_id", user.id),
  ]);

  try {
    const { data: roleData } = await supabaseAdmin
      .from("user_master")
      .select("role:roles(code)")
      .eq("id", user.id)
      .single();
    const rCode =
      (roleData as any)?.role?.code ||
      (Array.isArray((roleData as any)?.role) ? (roleData as any)?.role[0]?.code : null);
    if (rCode === "SUPER_ADMIN") {
      await supabaseAdmin
        .from("notification_queue")
        .delete()
        .eq("target_user_id", "GLOBAL_OPS");
    }
  } catch {}
}

export async function deleteQueueNotification(
  notificationId: string,
  source?: "queue" | "task_notif"
) {
  const cookieStore = await cookies();
  const supabase = createClient(cookieStore);
  const { user } = await getCachedUser();
  if (!user) throw new Error("Unauthorized");

  if (source === "task_notif") {
    await supabaseAdmin
      .from("task_notifications")
      .delete()
      .eq("id", notificationId)
      .eq("user_id", user.id);
    return;
  }

  const { data: notif } = await supabaseAdmin
    .from("notification_queue")
    .select("target_user_id, recipient_id, payload")
    .eq("id", notificationId)
    .maybeSingle();

  if (!notif) {
    await supabaseAdmin
      .from("task_notifications")
      .delete()
      .eq("id", notificationId)
      .eq("user_id", user.id);
    return;
  }

  if (notif.target_user_id !== user.id && notif.recipient_id !== user.id && notif.target_user_id !== 'GLOBAL_OPS') {
    throw new Error("Unauthorized");
  }

  await supabaseAdmin.from("notification_queue").delete().eq("id", notificationId);
  if ((notif as any).payload?.id) {
    await supabaseAdmin
      .from("task_notifications")
      .delete()
      .eq("id", (notif as any).payload.id)
      .eq("user_id", user.id);
  }
}

export async function clearAllQueueNotifications() {
  const cookieStore = await cookies();
  const supabase = createClient(cookieStore);
  const { user } = await getCachedUser();
  if (!user) throw new Error("Unauthorized");

  await Promise.all([
    supabaseAdmin.from("notification_queue").delete().or(`target_user_id.eq.${user.id},recipient_id.eq.${user.id}`),
    supabaseAdmin.from("task_notifications").delete().eq("user_id", user.id),
  ]);
  
  // Try to clear GLOBAL_OPS if they are admin, fail silently if not
  try {
     const { data: roleData } = await supabaseAdmin.from("user_master").select("role:roles(code)").eq("id", user.id).single();
     const rCode = (roleData as any)?.role?.code || (Array.isArray((roleData as any)?.role) ? (roleData as any)?.role[0]?.code : null);
     if (rCode === 'SUPER_ADMIN') {
        await supabaseAdmin.from("notification_queue").delete().eq("target_user_id", 'GLOBAL_OPS');
     }
  } catch (e) {}
}

// Nodemailer will be dynamically imported in dispatchNotification

import { fetchSpecificEventConfig, fetchSystemEmailConfig } from "./email-config";
import { evaluateEmailRecipients } from "@/lib/email/recipient-policy";

export async function dispatchNotification(
  userId: string, 
  title: string, 
  message: string, 
  link?: string,
  moduleCode?: string,
  eventCode?: string,
  customPayload?: Record<string, any>
) {
  
  // 0. Fail-Fast Trigger Interceptor
  let isEmailEnabled = true;
  let isInAppEnabled = true;
  
  if (moduleCode && eventCode) {
    const config = await fetchSpecificEventConfig(moduleCode, eventCode);
    if (config) {
      isEmailEnabled = config.is_email_enabled !== false;
      isInAppEnabled = config.is_inapp_enabled !== false;
    }
  }

  if (customPayload?._disableEmail) {
    isEmailEnabled = false;
  }
    
    // If both are disabled, abort immediately to save resources
    if (!isEmailEnabled && !isInAppEnabled) {
      console.log(`[Notification Engine] Trigger aborted for ${moduleCode}:${eventCode} - both channels disabled.`);
      return;
    }

  const isMessenger = moduleCode === "CHANDAK_MESSENGER" || Boolean(link?.includes("#messenger:"));
  const rawLinkSegment = link
    ? (link.includes("task=")
        ? link.split("task=")[1]
        : link.includes("id=")
          ? link.split("id=")[1]
          : link.split("/").pop()) || "SYS"
    : "SYS";
  const extractedEntityId = isMessenger
    ? (customPayload?.entity_code || "CHAT")
    : rawLinkSegment;

  // 1. Insert into DB (In-App Queue)
  let notif: any = null;
  if (isInAppEnabled) {
    const sixtySecondsAgo = new Date(Date.now() - 60000).toISOString();
    const { data: recentExisting } = await supabaseAdmin
      .from("task_notifications")
      .select("id")
      .eq("user_id", userId)
      .eq("title", title)
      .gte("created_at", sixtySecondsAgo)
      .limit(1);

    if (!recentExisting || recentExisting.length === 0) {
      const { data: insertedNotif, error: notifError } = await supabaseAdmin.from("task_notifications").insert([{
        user_id: userId,
        title,
        message,
        link,
        is_read: false
      }]).select().single();
      if (notifError) console.error("Error inserting task_notification:", notifError);
      notif = insertedNotif;

      // Also insert into global notification queue for realtime stream consumers
      try {
        const modUpper = String(moduleCode || "").toUpperCase();
        const lowerLink = String(link || "").toLowerCase();
        const isWorkspace = !isMessenger && (modUpper === 'WORKSPACE' || (lowerLink.includes('workspaces') && !lowerLink.includes('task=') && !lowerLink.includes('/tasks/')));
        const isRequirement = !isMessenger && (modUpper.includes('REQUIREMENT') || lowerLink.includes('/requirements'));
        const isTicket = !isMessenger && (modUpper.includes('TICKET') || lowerLink.includes('/tickets'));
        const isDesign = !isMessenger && (modUpper.includes('DESIGN') || lowerLink.startsWith('/design'));
        const isMeet = !isMessenger && (modUpper.includes('MEET') || lowerLink.startsWith('/meet'));
        const isVehicle = !isMessenger && (modUpper.includes('VEHICLE') || modUpper.includes('FLEET') || lowerLink.startsWith('/vehicle'));
        const isAmc = !isMessenger && (modUpper.includes('AMC') || lowerLink.startsWith('/amc'));
        const isBudget = !isMessenger && (modUpper.includes('BUDGET') || lowerLink.startsWith('/budget'));
        const isAudit = !isMessenger && (modUpper.includes('AUDIT') || lowerLink.startsWith('/audit'));

        const entityType = isMessenger
          ? 'messenger'
          : isWorkspace
            ? 'workspace'
            : isRequirement
              ? 'requirement'
              : isTicket
                ? 'ticket'
                : isDesign
                  ? 'design'
                  : isMeet
                    ? 'meet'
                    : isVehicle
                      ? 'vehicle'
                      : isAmc
                        ? 'amc'
                        : isBudget
                          ? 'budget'
                          : isAudit
                            ? 'audit'
                            : 'task';

        const moduleType = isMessenger
          ? 'messenger'
          : isWorkspace
            ? 'workspaces'
            : isRequirement
              ? 'requirements'
              : isTicket
                ? 'tickets'
                : isDesign
                  ? 'designs'
                  : isMeet
                    ? 'meets'
                    : isVehicle
                      ? 'vehicles'
                      : isAmc
                        ? 'amc'
                        : isBudget
                          ? 'budget'
                          : isAudit
                            ? 'audit'
                            : 'tasks';

        let resolvedActor =
          customPayload?.actor_name ||
          customPayload?.changed_by ||
          customPayload?.creator_name ||
          customPayload?.['Mentioned By'] ||
          customPayload?.sender_name ||
          '';

        const actorIdCandidate = customPayload?.actor_id || customPayload?.triggering_user_id;
        if ((!resolvedActor || resolvedActor === 'System') && actorIdCandidate) {
          try {
            const { data: actorUser } = await supabaseAdmin
              .from('user_master')
              .select('full_name')
              .eq('id', actorIdCandidate)
              .maybeSingle();
            if (actorUser?.full_name) resolvedActor = actorUser.full_name;
          } catch {}
        }
        if (!resolvedActor) resolvedActor = 'System';

        let locationBreadcrumb = customPayload?.location || customPayload?.workspace_name || null;
        let entityCode =
          customPayload?.task_code ||
          customPayload?.ticket_no ||
          customPayload?.ticket_code ||
          customPayload?.req_code ||
          customPayload?.drawing_number ||
          customPayload?.entity_code ||
          null;
        const entityLabel =
          customPayload?.task_name ||
          customPayload?.ticket_title ||
          customPayload?.req_name ||
          customPayload?.entity_label ||
          null;

        if (!locationBreadcrumb && customPayload?.workspace_id) {
          try {
            const { data: ws } = await supabaseAdmin
              .from('workspaces')
              .select('workspace_name, parent:workspaces!parent_workspace_id(workspace_name)')
              .eq('id', customPayload.workspace_id)
              .maybeSingle();
            if (ws?.workspace_name) {
              const pObj = Array.isArray((ws as any).parent) ? (ws as any).parent[0] : (ws as any).parent;
              locationBreadcrumb = pObj?.workspace_name && pObj.workspace_name !== ws.workspace_name
                ? `${pObj.workspace_name} › ${ws.workspace_name}`
                : ws.workspace_name;
            }
          } catch {}
        }

        const normalizedUrl = normalizeRedirectPath(link);

        await supabaseAdmin.from('notification_queue').insert([{
          target_user_id: userId,
          recipient_id: userId,
          entity_type: entityType,
          entity_id: entityCode || extractedEntityId,
          module: moduleType,
          action_type: eventCode?.toLowerCase() || 'notification',
          actor: resolvedActor,
          redirect_url: normalizedUrl,
          priority_level: eventCode === 'CRITICAL' ? 'CRITICAL' : 'MEDIUM',
          is_read: false,
          payload: { 
            id: notif?.id || null,
            title,
            message,
            entity_code: entityCode,
            entity_label: entityLabel,
            location: locationBreadcrumb,
            action_detail: customPayload?.status_transition
              ? `Status: ${customPayload.status_transition}`
              : customPayload?.status
                ? `Status: ${customPayload.status}`
                : null,
            remarks: customPayload?.remarks || customPayload?.remark || null,
            changed_by: resolvedActor,
          }
        }]);
      } catch (e) {
        console.error('Failed to insert into notification_queue', e);
      }
    }
  }

  // 2. Email Delivery Phase
  if (isEmailEnabled) {
    // Fetch active, non-deleted User Email and enforce corporate Microsoft policy
    const { data: user } = await supabaseAdmin
      .from("user_master")
      .select("email, full_name, is_active, is_deleted")
      .eq("id", userId)
      .maybeSingle();
    if (!user?.email || user.is_active !== true || user.is_deleted !== false) return;

    const { allowed } = await evaluateEmailRecipients([user.email]);
    if (allowed.length === 0) return;

    // Build absolute URL for emails from configured tenant site URL
    const { getTenantConfig } = await import('@/lib/config/tenant');
    const tenantConfig = await getTenantConfig();
    const baseUrl = tenantConfig.siteUrl;
    
    const { createDirectActivityUrl, transformEmailContentLinks } = await import('@/lib/auth/direct-access');
    const directLink = link ? createDirectActivityUrl(userId, user.email, link, baseUrl) : '';

    // Insert into corporate email_queue table
    try {
      const { buildEmailCardHtml, inferActionText } = await import('@/lib/email/email-renderer');
      let finalSubject = title;
      let finalBody = '';

      if (moduleCode && eventCode) {
        const { data: template } = await supabaseAdmin
          .from("email_templates")
          .select("subject, html_body")
          .ilike("module", moduleCode)
          .ilike("event", eventCode)
          .eq("is_active", true)
          .single();

        if (template) {
          const payload = { title, message, link: directLink, recipient_name: user.full_name || user.email, ...(customPayload || {}) };
          const hydrate = (text: string) => {
            if (!text) return text;
            let hydrated = text;
            const matches = hydrated.match(/{{(.*?)}}/g);
            if (matches) {
              matches.forEach(match => {
                const key = match.replace(/[{}]/g, "").trim();
                const value = payload[key as keyof typeof payload] !== undefined && payload[key as keyof typeof payload] !== null ? payload[key as keyof typeof payload] : "";
                hydrated = hydrated.replace(match, String(value));
              });
            }
            return hydrated;
          };

          if (template.subject) finalSubject = hydrate(template.subject);
          if (template.html_body) finalBody = hydrate(template.html_body);
        }
      }

      // If no custom template or template has no html_body, dynamically build rich HTML card
      if (!finalBody) {
        const cardDetails = { ...(customPayload || {}) };
        delete cardDetails._disableEmail;
        delete cardDetails._disableInApp;

        finalBody = buildEmailCardHtml({
          title,
          description: message,
          details: Object.keys(cardDetails).length > 0 ? cardDetails : undefined,
          actionUrl: directLink || undefined,
          actionText: inferActionText(title, directLink)
        });
      }

      // Transform any remaining site links to direct access links for this recipient
      finalBody = transformEmailContentLinks(finalBody, userId, user.email, baseUrl);

      // 60-second Anti-Spam / Rapid Coalescing Gate:
      const targetEntityId = String(customPayload?.task_id || customPayload?.entity_id || extractedEntityId || '');
      const sixtySecondsAgo = new Date(Date.now() - 60000).toISOString();
      const { data: recentQueued } = await supabaseAdmin
        .from('email_queue')
        .select('subject, body_template')
        .eq('recipient_email', user.email)
        .gte('created_at', sixtySecondsAgo);

      const isDuplicate = recentQueued && recentQueued.some(q => {
        if (targetEntityId && targetEntityId !== 'SYS' && q.body_template?.includes(targetEntityId)) return true;
        if (finalSubject && q.subject?.includes(finalSubject)) return true;
        return false;
      });

      if (isDuplicate) {
        console.log(`[dispatchNotification] Coalesced duplicate email for ${user.email} on entity ${targetEntityId} within 60s window.`);
        return;
      }

      if (targetEntityId && targetEntityId !== 'SYS') {
        finalBody += `\n<!-- entity_id:${targetEntityId} -->`;
      }

      await supabaseAdmin.from('email_queue').insert([{
        recipient_email: user.email,
        recipient_user_id: userId,
        subject: finalSubject,
        body_template: finalBody,
        is_sent: false
      }]);
      
      // Async trigger the queue processor in the background
      import('./email-queue').then(module => {
        module.processEmailQueueAsync().catch((e) => console.error("Instant cron trigger failed:", e));
      });
      
    } catch (e) {
      console.error('Failed to insert into email_queue', e);
    }
  }
}

export async function handleMentions(
  entityId: string,
  messageId: string,
  mentionedUserIds: string[] = [],
  isAll: boolean = false,
  _senderId?: string,
  entityType: 'task' | 'ticket' = 'task'
) {
  const cookieStore = await cookies();
  const supabase = createClient(cookieStore);
  const { data: { user: authUser } } = await supabase.auth.getUser();
  if (!authUser) throw new Error("Unauthorized");

  const { canAccessTask, canAccessTicket } = await import("@/lib/permissions");
  const allowed =
    entityType === 'ticket'
      ? await canAccessTicket(authUser.id, entityId)
      : await canAccessTask(authUser.id, entityId);
  if (!allowed) throw new Error("Forbidden");

  const senderId = authUser.id;
  let targetUserIds = new Set<string>(mentionedUserIds);
  let workspaceId: string | null = null;
  let entityLabel = entityType === 'ticket' ? 'Ticket' : 'Task';

  if (entityType === 'ticket') {
    const { data: ticket } = await supabaseAdmin.from("tickets").select("id, code, title, department_id").eq("id", entityId).single();
    if (ticket) {
      entityLabel = ticket.code ? `Ticket #${ticket.code}` : (ticket.title || 'Ticket');
      if (isAll && ticket.department_id) {
        const { data: deptUsers } = await supabaseAdmin.from("user_master").select("id").eq("department_id", ticket.department_id).eq("is_active", true).eq("is_deleted", false);
        deptUsers?.forEach(u => targetUserIds.add(u.id));
      }
    }
  } else {
    const { data: task } = await supabaseAdmin.from("tasks").select("workspace_id, subject").eq("id", entityId).single();
    if (task) {
      workspaceId = task.workspace_id;
      entityLabel = task.subject || 'Task';
    }
  }

  if (isAll && workspaceId) {
    const { data: members } = await supabaseAdmin.from("workspace_members").select("user_id").eq("workspace_id", workspaceId);
    if (members) {
      members.forEach(m => targetUserIds.add(m.user_id));
    }
  }

  // Remove the sender from the notification list so they don't notify themselves
  if (senderId) {
    targetUserIds.delete(senderId);
  }

  const matchedUserIds = Array.from(targetUserIds);
  if (matchedUserIds.length === 0) return;

  // Insert mentions into DB for tracking
  if (entityType === 'task') {
    const mentionsToInsert = matchedUserIds.map(uid => ({
      message_id: messageId,
      mentioned_user_id: uid
    }));
    try {
      await supabaseAdmin.from("task_mentions").insert(mentionsToInsert);
    } catch (e) {
      console.warn("task_mentions insert notice:", e);
    }
  }

  // Fetch sender name for better notification
  const { data: sender } = await supabaseAdmin.from("user_master").select("full_name").eq("id", senderId).single();
  const senderName = sender?.full_name || "A team member";

  const notifTitle = isAll 
    ? `Announcement in ${entityLabel} from ${senderName}` 
    : `Mentioned in ${entityLabel} by ${senderName}`;
  const notifMessage = isAll 
    ? `${senderName} mentioned @All in ${entityLabel.toLowerCase()} chat.`
    : `${senderName} mentioned you in ${entityLabel.toLowerCase()} chat.`;

  const link = entityType === 'ticket' ? `/tickets?id=${entityId}` : `/tasks/${entityId}`;

  // Trigger Notifications for each mention
  for (const uid of matchedUserIds) {
    await dispatchNotification(
      uid,
      notifTitle,
      notifMessage,
      link,
      entityType === 'ticket' ? 'TICKETS' : 'TASKS',
      'MENTION',
      {
        [entityType === 'ticket' ? 'ticket_title' : 'task_name']: entityLabel,
        'Mentioned By': senderName,
        'Type': isAll ? 'Announcement (@All)' : 'Direct Mention'
      }
    );
  }
}

export async function markMentionsReadForTask(taskId: string) {
  const cookieStore = await cookies();
  const supabase = createClient(cookieStore);
  const { data: userData } = await supabase.auth.getUser();
  const userId = userData.user?.id;
  if (!userId) return;

  // Fetch message ids for the task
  const { data: msgs } = await supabase.from('task_chat_messages').select('id').eq('task_id', taskId);
  const msgIds = (msgs || []).map((m: any) => m.id);
  if (msgIds.length === 0) return;

  // Mark mentions for this user and those messages as read
  const { error } = await supabase.from('task_mentions').update({ is_read: true }).eq('mentioned_user_id', userId).in('message_id', msgIds);
  if (error) console.error('Failed to mark mentions read', error);
}
