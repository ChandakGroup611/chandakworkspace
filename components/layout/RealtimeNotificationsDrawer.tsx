"use client";

import React, { useState, useEffect, useMemo, useCallback } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import { createClient } from "@/utils/supabase/client";
import {
  Bell,
  Car,
  Check,
  CheckCircle2,
  CheckSquare,
  ChevronDown,
  ChevronUp,
  ClipboardCheck,
  Compass,
  ExternalLink,
  FileCheck2,
  FolderKanban,
  Loader2,
  MapPin,
  MessageSquare,
  Settings2,
  ShieldAlert,
  ShieldCheck,
  Ticket,
  Trash2,
  UserCheck,
  Video,
  Wallet,
  X,
} from "lucide-react";
import { EnterpriseDrawerShell } from "@/components/ui/enterprise/EnterpriseDrawerShell";
import { useProfile, usePermissions } from "@/hooks/usePermissions";
import {
  clearAllQueueNotifications,
  deleteQueueNotification,
  fetchNotificationFeedAction,
  markAllQueueNotificationsReadAction,
  markQueueNotificationReadAction,
} from "@/lib/actions/notifications";
import { AppButton } from "@/components/ui/AppButton";
import { formatDateTime } from "@/components/ui/data";
import {
  formatNotificationDisplay,
  MODULE_STYLE_MAP,
  type CanonicalModuleKey,
} from "@/lib/notifications/format-notification";

export interface NotificationItem {
  id: string;
  source?: "queue" | "task_notif";
  entity_type: string;
  entity_id: string;
  module: string;
  action_type: string;
  actor: string;
  target_user_id: string;
  payload: Record<string, any>;
  redirect_url: string;
  priority_level: "LOW" | "MEDIUM" | "HIGH" | "CRITICAL";
  is_read: boolean;
  created_at: string;
  actor_name?: string;
  resolved_entity_label?: string;
  resolved_entity_code?: string;
  resolved_location?: string;
}

const MODULE_ICON_MAP: Record<CanonicalModuleKey, React.ElementType> = {
  tasks: CheckSquare,
  workspaces: FolderKanban,
  tickets: Ticket,
  requirements: FileCheck2,
  designs: Compass,
  meets: Video,
  vehicles: Car,
  amc: ShieldCheck,
  budget: Wallet,
  audit: ClipboardCheck,
  messenger: MessageSquare,
  system: Settings2,
};

const PAGE_SIZE = 30;

export default function RealtimeNotificationsDrawer() {
  const router = useRouter();
  const supabase = useMemo(() => createClient(), []);
  const [mounted, setMounted] = useState(false);
  const [isOpen, setIsOpen] = useState(false);
  const [activeFilter, setActiveFilter] = useState<"UNREAD" | "CRITICAL" | "ALL">("UNREAD");
  const [moduleFilter, setModuleFilter] = useState<string>("ALL");
  const [toasts, setToasts] = useState<NotificationItem[]>([]);

  const { data: profile } = useProfile();
  const { roleCode } = usePermissions();
  const currentUserId = profile?.id;

  const [items, setItems] = useState<NotificationItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [totalMatching, setTotalMatching] = useState(0);
  const [unreadCount, setUnreadCount] = useState(0);
  const [criticalCount, setCriticalCount] = useState(0);
  const [allCount, setAllCount] = useState(0);
  const [moduleCounts, setModuleCounts] = useState<Record<string, number>>({});
  const [expandedDetailsIds, setExpandedDetailsIds] = useState<Set<string>>(new Set());

  const loadFeed = useCallback(
    async (opts?: { reset?: boolean; currentOffset?: number }) => {
      if (!currentUserId) return;
      const reset = opts?.reset ?? true;
      const nextOffset = reset ? 0 : (opts?.currentOffset ?? items.length);

      if (reset) setLoading(true);
      else setLoadingMore(true);

      try {
        const res = await fetchNotificationFeedAction({
          filter: activeFilter,
          moduleFilter,
          offset: nextOffset,
          limit: PAGE_SIZE,
        });

        setUnreadCount(res.unreadCount);
        setCriticalCount(res.criticalCount);
        setAllCount(res.allCount);
        setTotalMatching(res.totalMatching);
        setModuleCounts(res.moduleCounts);
        setHasMore(res.hasMore);

        if (reset) {
          setItems(res.items as NotificationItem[]);
        } else {
          setItems((prev) => {
            const seen = new Set(prev.map((p) => p.id));
            const merged = [...prev];
            for (const row of res.items as NotificationItem[]) {
              if (!seen.has(row.id)) merged.push(row);
            }
            return merged;
          });
        }
      } catch (err) {
        console.error("[NotificationsDrawer] Failed to fetch feed:", err);
      } finally {
        setLoading(false);
        setLoadingMore(false);
      }
    },
    [currentUserId, activeFilter, moduleFilter, items.length]
  );

  useEffect(() => {
    setMounted(true);
  }, []);

  // Load initial summary and refresh whenever filter/moduleFilter changes
  useEffect(() => {
    if (!mounted || !currentUserId) return;
    loadFeed({ reset: true });
  }, [mounted, currentUserId, activeFilter, moduleFilter]);

  // Realtime subscription active for live updates & badge accuracy
  useEffect(() => {
    if (!mounted || !currentUserId) return;
    const channelId = `global_notification_buffer_${currentUserId}_${Date.now()}`;
    const channel = supabase
      .channel(channelId)
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "notification_queue" },
        (payload: any) => {
          const newItem = payload.new as NotificationItem;
          const isGlobal = newItem.target_user_id === "GLOBAL_OPS";
          if (
            newItem.target_user_id === currentUserId ||
            (newItem as any).recipient_id === currentUserId ||
            (isGlobal && roleCode === "SUPER_ADMIN")
          ) {
            loadFeed({ reset: true });
          }
        }
      )
      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "task_notifications",
          filter: `user_id=eq.${currentUserId}`,
        },
        () => {
          loadFeed({ reset: true });
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [mounted, currentUserId, roleCode]);

  const handleOpenNotification = async (item: NotificationItem) => {
    const view = formatNotificationDisplay(item);

    if (!item.is_read) {
      setItems((prev) =>
        activeFilter === "UNREAD"
          ? prev.filter((n) => n.id !== item.id)
          : prev.map((n) => (n.id === item.id ? { ...n, is_read: true } : n))
      );
      setUnreadCount((c) => Math.max(0, c - 1));
      if (item.priority_level === "CRITICAL") {
        setCriticalCount((c) => Math.max(0, c - 1));
      }
      try {
        await markQueueNotificationReadAction(item.id, item.source);
      } catch (e) {
        console.error("[Notifications] mark read error:", e);
      }
    }

    if (view.redirectPath) {
      const target = view.redirectPath;
      const messengerMatch = target.match(/#messenger:([a-zA-Z0-9-]+)/);
      if (messengerMatch) {
        window.location.hash = `messenger:${messengerMatch[1]}`;
        window.dispatchEvent(new HashChangeEvent("hashchange"));
        setIsOpen(false);
        return;
      }
      setIsOpen(false);
      router.push(target);
    }
  };

  const handleMarkSingleRead = async (e: React.MouseEvent, item: NotificationItem) => {
    e.stopPropagation();
    if (item.is_read) return;
    setItems((prev) =>
      activeFilter === "UNREAD"
        ? prev.filter((n) => n.id !== item.id)
        : prev.map((n) => (n.id === item.id ? { ...n, is_read: true } : n))
    );
    setUnreadCount((c) => Math.max(0, c - 1));
    if (item.priority_level === "CRITICAL") {
      setCriticalCount((c) => Math.max(0, c - 1));
    }
    try {
      await markQueueNotificationReadAction(item.id, item.source);
    } catch (err) {
      console.error(err);
    }
  };

  const handleDismissNotification = async (
    e: React.MouseEvent,
    item: NotificationItem
  ) => {
    e.stopPropagation();
    setItems((prev) => prev.filter((n) => n.id !== item.id));
    setTotalMatching((c) => Math.max(0, c - 1));
    setAllCount((c) => Math.max(0, c - 1));
    if (!item.is_read) {
      setUnreadCount((c) => Math.max(0, c - 1));
      if (item.priority_level === "CRITICAL") setCriticalCount((c) => Math.max(0, c - 1));
    }
    try {
      await deleteQueueNotification(item.id, item.source);
    } catch (err) {
      console.error(err);
    }
  };

  const handleMarkAllRead = async () => {
    if (unreadCount === 0) return;
    setUnreadCount(0);
    setCriticalCount(0);
    if (activeFilter === "UNREAD") {
      setItems([]);
      setTotalMatching(0);
      setHasMore(false);
    } else {
      setItems((prev) => prev.map((n) => ({ ...n, is_read: true })));
    }
    try {
      await markAllQueueNotificationsReadAction();
      await loadFeed({ reset: true });
    } catch (err) {
      console.error(err);
    }
  };

  const handleClearAll = async () => {
    setItems([]);
    setTotalMatching(0);
    setUnreadCount(0);
    setCriticalCount(0);
    setAllCount(0);
    setModuleCounts({});
    setHasMore(false);
    try {
      await clearAllQueueNotifications();
    } catch (err) {
      console.error(err);
    }
  };

  const toggleExpandedDetails = (e: React.MouseEvent, id: string) => {
    e.stopPropagation();
    setExpandedDetailsIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const availableModuleTabs = useMemo(() => {
    const order: CanonicalModuleKey[] = [
      "tasks",
      "workspaces",
      "tickets",
      "requirements",
      "designs",
      "meets",
      "vehicles",
      "amc",
      "budget",
      "audit",
      "messenger",
      "system",
    ];
    return order.filter((k) => (moduleCounts[k] || 0) > 0 || moduleFilter === k);
  }, [moduleCounts, moduleFilter]);

  return (
    <>
      <AppButton
        type="button"
        variant="ghost"
        size="icon-sm"
        aria-label="Open notifications"
        onClick={() => {
          const next = !isOpen;
          setIsOpen(next);
          if (next) loadFeed({ reset: true });
        }}
        className="relative"
      >
        <Bell className={`h-4 w-4 ${unreadCount > 0 ? "text-primary" : "text-muted"}`} />
        {unreadCount > 0 && (
          <span className="absolute -top-1 -right-1 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-danger px-1 text-[10px] font-semibold text-primary-foreground shadow-xs ring-2 ring-surface font-mono leading-none z-10">
            {unreadCount > 99 ? "99+" : unreadCount}
          </span>
        )}
      </AppButton>

      {/* Live Toast Notification Overlay */}
      {mounted &&
        toasts.length > 0 &&
        createPortal(
          <div className="fixed top-6 right-6 z-[var(--z-toast)] flex flex-col gap-3 w-full max-w-sm px-4 pointer-events-none">
            {toasts.map((toast) => {
              const isCritical = toast.priority_level === "CRITICAL";
              const view = formatNotificationDisplay(toast);
              const ModIcon = isCritical ? ShieldAlert : MODULE_ICON_MAP[view.moduleKey];

              return (
                <div
                  key={toast.id}
                  className={`pointer-events-auto flex items-start gap-3 rounded-xl p-3.5 bg-surface border border-border border-l-[3px] ${
                    isCritical ? "border-l-danger" : view.style.borderAccent
                  } text-foreground shadow-lg transition-colors hover:bg-surface-hover group animate-in slide-in-from-right-12 duration-200`}
                >
                  <div
                    role="button"
                    tabIndex={0}
                    onClick={() => handleOpenNotification(toast)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        handleOpenNotification(toast);
                      }
                    }}
                    className="flex-1 flex items-start gap-3 text-left cursor-pointer min-w-0 focus-visible:outline-2 focus-visible:outline-ring rounded-md"
                  >
                    <div
                      className={`shrink-0 mt-0.5 p-2 rounded-lg border ${
                        isCritical
                          ? "bg-danger-soft text-danger-text border-danger-border"
                          : view.style.iconBoxClass
                      }`}
                    >
                      <ModIcon className="h-4 w-4" aria-hidden />
                    </div>
                    <div className="flex-1 min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                        <span className={`rounded border px-1.5 py-0.5 font-medium ${view.style.pillClass}`}>
                          {view.moduleLabel}
                        </span>
                        {view.badgeCode && (
                          <span className="font-mono font-medium text-muted">{view.badgeCode}</span>
                        )}
                      </div>
                      <h4 className="text-xs font-semibold leading-snug text-foreground break-words">
                        {view.title}
                      </h4>
                      {view.remark && (
                        <p className="text-xs text-muted line-clamp-2 break-words">{view.remark}</p>
                      )}
                      <div className="flex items-center justify-between text-[11px] pt-1 border-t border-border mt-1 text-muted">
                        <span>By: <strong className="font-medium text-foreground">{view.actorLabel}</strong></span>
                        <span className="text-primary font-medium group-hover:underline">Open &rarr;</span>
                      </div>
                    </div>
                  </div>

                  <AppButton
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    aria-label="Dismiss toast"
                    onClick={(e) => {
                      e.stopPropagation();
                      setToasts((prev) => prev.filter((t) => t.id !== toast.id));
                    }}
                  >
                    <X className="h-3.5 w-3.5" />
                  </AppButton>
                </div>
              );
            })}
          </div>,
          document.body
        )}

      {isOpen && (
        <EnterpriseDrawerShell
          title={
            <div className="flex items-center gap-2">
              <div className="p-1.5 rounded-lg bg-accent-soft text-accent-soft-text shrink-0">
                <Bell className="h-4 w-4" aria-hidden />
              </div>
              <span className="text-sm font-semibold text-heading">Notifications</span>
            </div>
          }
          subtitle="Module activity, remarks & assignments"
          onClose={() => setIsOpen(false)}
          size="md"
          footer={
            <div className="w-full px-1 py-1.5 text-xs text-muted flex flex-wrap items-center justify-between gap-2">
              <span className="tabular-nums">
                Showing {items.length} of {totalMatching} matching ({allCount} total)
              </span>
              {allCount > 0 && (
                <AppButton
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={handleClearAll}
                  className="text-danger-text hover:bg-danger-soft"
                >
                  Clear all
                </AppButton>
              )}
            </div>
          }
        >
          <div className="flex flex-col h-full space-y-3">
            {/* Top Status Filters + Mark All Read */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="p-1 rounded-lg flex flex-wrap items-center gap-1 bg-sunken border border-border">
                <AppButton
                  type="button"
                  size="sm"
                  variant={activeFilter === "UNREAD" ? "primary" : "ghost"}
                  onClick={() => setActiveFilter("UNREAD")}
                  className="h-8 text-xs font-medium px-2.5"
                >
                  Unread ({unreadCount})
                </AppButton>
                <AppButton
                  type="button"
                  size="sm"
                  variant={activeFilter === "CRITICAL" ? "primary" : "ghost"}
                  onClick={() => setActiveFilter("CRITICAL")}
                  className="h-8 text-xs font-medium px-2.5"
                >
                  Urgent ({criticalCount})
                </AppButton>
                <AppButton
                  type="button"
                  size="sm"
                  variant={activeFilter === "ALL" ? "primary" : "ghost"}
                  onClick={() => setActiveFilter("ALL")}
                  className="h-8 text-xs font-medium px-2.5"
                >
                  All ({allCount})
                </AppButton>
              </div>

              {unreadCount > 0 && (
                <AppButton
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={handleMarkAllRead}
                  leftIcon={<Check className="h-3.5 w-3.5" />}
                  className="h-8 text-xs font-medium"
                >
                  Mark all read
                </AppButton>
              )}
            </div>

            {/* Module Color Filter Pills */}
            {availableModuleTabs.length > 0 && (
              <div
                role="tablist"
                aria-label="Filter by module"
                className="flex items-center gap-1.5 overflow-x-auto pb-1 no-scrollbar"
              >
                <AppButton
                  type="button"
                  size="sm"
                  variant={moduleFilter === "ALL" ? "primary" : "secondary"}
                  onClick={() => setModuleFilter("ALL")}
                  className="h-7 px-2.5 text-[11px] shrink-0"
                >
                  All modules
                </AppButton>
                {availableModuleTabs.map((modKey) => {
                  const spec = MODULE_STYLE_MAP[modKey];
                  const ModIcon = MODULE_ICON_MAP[modKey];
                  const active = moduleFilter === modKey;
                  return (
                    <AppButton
                      key={modKey}
                      type="button"
                      size="sm"
                      variant={active ? "primary" : "outline"}
                      onClick={() => setModuleFilter(active ? "ALL" : modKey)}
                      className="h-7 px-2.5 text-[11px] shrink-0 gap-1.5"
                    >
                      <ModIcon className="h-3 w-3" aria-hidden />
                      <span>{spec.shortLabel}</span>
                      <span
                        className={`rounded px-1 text-[10px] tabular-nums ${
                          active ? "bg-surface/20" : "bg-sunken text-subtle"
                        }`}
                      >
                        {moduleCounts[modKey] || 0}
                      </span>
                    </AppButton>
                  );
                })}
              </div>
            )}

            {/* Feed List */}
            <div className="flex-1 space-y-2.5 pb-4 overflow-y-auto pr-0.5">
              {loading ? (
                <div className="space-y-2.5 py-2">
                  {[1, 2, 3, 4].map((i) => (
                    <div key={i} className="h-24 rounded-lg animate-pulse border bg-surface border-border" />
                  ))}
                </div>
              ) : items.length === 0 ? (
                <div className="text-center py-12 space-y-2 text-muted">
                  <CheckCircle2 className="h-6 w-6 mx-auto text-success" />
                  <p className="text-xs font-medium text-foreground">No notifications here</p>
                  <p className="text-[11px] text-muted">
                    {activeFilter === "UNREAD"
                      ? "Switch to All or another module filter to review older updates."
                      : "New activity across your modules will appear here."}
                  </p>
                </div>
              ) : (
                <>
                  {items.map((item) => {
                    const isCritical = item.priority_level === "CRITICAL";
                    const view = formatNotificationDisplay(item);
                    const ModIcon = isCritical ? ShieldAlert : MODULE_ICON_MAP[view.moduleKey];
                    const isExpanded = expandedDetailsIds.has(item.id);

                    return (
                      <div
                        key={item.id}
                        className={`rounded-lg border border-l-[3px] transition-colors ${
                          isCritical
                            ? "border-danger-border border-l-danger bg-danger-soft/25"
                            : `border-border ${view.style.borderAccent} ${
                                !item.is_read ? "bg-elevated shadow-2xs" : "bg-surface/75 opacity-90"
                              }`
                        }`}
                      >
                        <div className="p-3 space-y-2">
                          {/* Row 1: Module Icon, Module Pill, Action, Ref Code, Date & Time */}
                          <div className="flex flex-wrap items-start justify-between gap-2">
                            <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                              <span
                                className={`inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md border ${
                                  isCritical
                                    ? "bg-danger-soft text-danger-text border-danger-border"
                                    : view.style.iconBoxClass
                                }`}
                              >
                                <ModIcon className="h-3.5 w-3.5" aria-hidden />
                              </span>
                              <span
                                className={`inline-flex items-center rounded border px-1.5 py-0.5 text-[11px] font-semibold ${
                                  isCritical
                                    ? "bg-danger-soft text-danger-text border-danger-border"
                                    : view.style.pillClass
                                }`}
                              >
                                {view.moduleLabel}
                              </span>
                              <span className="rounded bg-sunken px-1.5 py-0.5 text-[11px] font-medium text-subtle">
                                {view.actionLabel}
                              </span>
                              {view.badgeCode && (
                                <span className="rounded border border-border bg-surface px-1.5 py-0.5 font-mono text-[10.5px] font-medium text-foreground">
                                  {view.badgeCode}
                                </span>
                              )}
                            </div>

                            <div className="flex flex-wrap items-center gap-1.5 sm:shrink-0 ml-auto">
                              {!item.is_read && (
                                <span
                                  className={`h-2 w-2 rounded-full ${
                                    isCritical ? "bg-danger" : view.style.dotClass
                                  }`}
                                  title="Unread"
                                />
                              )}
                              <time
                                dateTime={item.created_at}
                                className="text-[11px] text-muted tabular-nums whitespace-nowrap"
                              >
                                {formatDateTime(item.created_at)}
                              </time>
                            </div>
                          </div>

                          {/* Row 2: Clickable Title & Reference Details */}
                          <div
                            role="button"
                            tabIndex={0}
                            onClick={() => handleOpenNotification(item)}
                            onKeyDown={(e) => {
                              if (e.key === "Enter" || e.key === " ") {
                                e.preventDefault();
                                handleOpenNotification(item);
                              }
                            }}
                            className="cursor-pointer space-y-1.5 rounded-md p-1 -m-1 hover:bg-surface-hover/70 focus-visible:outline-2 focus-visible:outline-ring"
                          >
                            <h4 className="text-[13px] font-semibold leading-snug text-foreground break-words">
                              {view.title}
                            </h4>

                            {view.location && (
                              <div className="flex items-center gap-1.5 text-[11.5px] text-subtle">
                                <MapPin className="h-3 w-3 shrink-0 text-muted" aria-hidden />
                                <span className="truncate" title={view.location}>
                                  {view.location}
                                </span>
                              </div>
                            )}

                            {view.actionDetail && (
                              <div className="text-[11.5px] font-medium text-foreground/90">
                                {view.actionDetail}
                              </div>
                            )}

                            {view.remark && (
                              <div className="rounded-md border border-border/80 bg-sunken/70 px-2.5 py-1.5 text-xs text-foreground/90 break-words">
                                <span className="font-semibold text-subtle">Remark: </span>
                                <span className={isExpanded ? "" : "line-clamp-2"}>{view.remark}</span>
                              </div>
                            )}

                            {view.detailsText && (isExpanded || !view.remark) && (
                              <p
                                className={`text-xs leading-relaxed text-muted break-words ${
                                  isExpanded ? "" : "line-clamp-2"
                                }`}
                              >
                                {view.detailsText}
                              </p>
                            )}
                          </div>

                          {/* Row 3: Actor, Expand Toggle & Actions */}
                          <div className="flex flex-wrap items-center justify-between gap-2 pt-1.5 border-t border-border/70 text-[11px] text-muted">
                            <div className="flex items-center gap-1.5 min-w-0">
                              <UserCheck className="h-3.5 w-3.5 shrink-0 text-muted" aria-hidden />
                              <span className="truncate">
                                By <strong className="font-semibold text-foreground">{view.actorLabel}</strong>
                              </span>
                            </div>

                            <div className="flex flex-wrap items-center gap-1 sm:shrink-0">
                              {(view.detailsText || (view.remark && view.remark.length > 90)) && (
                                <AppButton
                                  type="button"
                                  size="sm"
                                  variant="ghost"
                                  onClick={(e) => toggleExpandedDetails(e, item.id)}
                                  className="h-7 px-2 text-[11px]"
                                  rightIcon={
                                    isExpanded ? (
                                      <ChevronUp className="h-3 w-3" />
                                    ) : (
                                      <ChevronDown className="h-3 w-3" />
                                    )
                                  }
                                >
                                  {isExpanded ? "Less" : "Details"}
                                </AppButton>
                              )}

                              {view.redirectPath && (
                                <AppButton
                                  type="button"
                                  size="sm"
                                  variant="ghost"
                                  onClick={() => handleOpenNotification(item)}
                                  className="h-7 px-2 text-[11px] text-primary"
                                  rightIcon={<ExternalLink className="h-3 w-3" />}
                                >
                                  Open
                                </AppButton>
                              )}

                              {!item.is_read && (
                                <AppButton
                                  type="button"
                                  size="icon-sm"
                                  variant="ghost"
                                  aria-label="Mark as read"
                                  title="Mark as read"
                                  onClick={(e) => handleMarkSingleRead(e, item)}
                                  className="h-9 w-9 sm:h-7 sm:w-7 text-muted hover:text-success-text"
                                >
                                  <Check className="h-3.5 w-3.5" />
                                </AppButton>
                              )}

                              <AppButton
                                type="button"
                                size="icon-sm"
                                variant="ghost"
                                aria-label="Delete notification"
                                title="Delete"
                                onClick={(e) => handleDismissNotification(e, item)}
                                className="h-9 w-9 sm:h-7 sm:w-7 text-muted hover:text-danger-text"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </AppButton>
                            </div>
                          </div>
                        </div>
                      </div>
                    );
                  })}

                  {hasMore && (
                    <div className="pt-1 pb-2 flex justify-center">
                      <AppButton
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={loadingMore}
                        onClick={() => loadFeed({ reset: false, currentOffset: items.length })}
                        leftIcon={loadingMore ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : undefined}
                        className="w-full"
                      >
                        {loadingMore
                          ? "Loading more…"
                          : `Load more (${Math.max(0, totalMatching - items.length)} remaining)`}
                      </AppButton>
                    </div>
                  )}
                </>
              )}
            </div>
          </div>
        </EnterpriseDrawerShell>
      )}
    </>
  );
}
