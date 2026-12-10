"use client";

import React, { useMemo, useState } from "react";
import { toast } from "react-toastify";
import {
  CheckCircle2,
  CheckSquare,
  CornerDownRight,
  Folder,
  FolderTree,
  Loader2,
  RefreshCw,
  Search,
  UserCheck,
  Users,
  X,
  AlertTriangle,
} from "lucide-react";
import { PageHeader } from "@/components/layout/PageHeader";
import { AppButton } from "@/components/ui/AppButton";
import { AppBadge } from "@/components/ui/AppBadge";
import {
  AppTable,
  AppTableBody,
  AppTableCell,
  AppTableContainer,
  AppTableHead,
  AppTableHeader,
  AppTableRow,
} from "@/components/ui/AppTable";
import { EmptyState } from "@/components/ui/feedback/States";
import { StatusBadge, UserCell } from "@/components/ui/data";
import {
  bulkUpdateMembersAction,
  fetchBulkMembersConsoleData,
  type BulkMemberRecord,
  type BulkMemberUserOption,
  type BulkRecordType,
  type BulkUpdateMembersResult,
  type MultiUpdateMode,
} from "@/lib/actions/bulk-members";

const TYPE_META: Record<
  BulkRecordType,
  { label: string; plural: string; icon: React.ElementType; badgeTone: string }
> = {
  WORKSPACE: {
    label: "Workspace",
    plural: "Workspaces",
    icon: Folder,
    badgeTone: "bg-accent-soft text-accent-soft-text",
  },
  SUB_WORKSPACE: {
    label: "Sub-workspace",
    plural: "Sub-workspaces",
    icon: FolderTree,
    badgeTone: "bg-sunken text-subtle",
  },
  TASK: {
    label: "Task",
    plural: "Tasks",
    icon: CheckSquare,
    badgeTone: "bg-info-soft text-info-text",
  },
  SUB_TASK: {
    label: "Sub-task",
    plural: "Sub-tasks",
    icon: CornerDownRight,
    badgeTone: "bg-sunken text-muted",
  },
};

const MULTI_MODE_OPTIONS: { value: MultiUpdateMode; label: string }[] = [
  { value: "none", label: "No change" },
  { value: "add", label: "Add selected" },
  { value: "remove", label: "Remove selected" },
  { value: "replace", label: "Replace entire list" },
];

const MANAGER_MODE_OPTIONS: { value: "none" | "add" | "remove"; label: string }[] = [
  { value: "none", label: "No change" },
  { value: "add", label: "Promote / Add as manager" },
  { value: "remove", label: "Demote manager to member" },
];

function UserChecklistRule({
  title,
  helper,
  emptyMessage,
  mode,
  onModeChange,
  modeOptions,
  selectedUserIds,
  onSelectedUserIdsChange,
  users,
  badgeTextByUserId,
}: {
  title: string;
  helper?: string;
  emptyMessage?: string;
  mode: string;
  onModeChange: (next: string) => void;
  modeOptions: { value: string; label: string }[];
  selectedUserIds: string[];
  onSelectedUserIdsChange: (next: string[]) => void;
  users: BulkMemberUserOption[];
  badgeTextByUserId?: Record<string, string>;
}) {
  const [userSearch, setUserSearch] = useState("");
  const active = mode !== "none";

  const filteredUsers = useMemo(() => {
    const q = userSearch.trim().toLowerCase();
    if (!q) return users;
    return users.filter(
      (u) =>
        u.full_name.toLowerCase().includes(q) ||
        u.email.toLowerCase().includes(q) ||
        (u.department_name || "").toLowerCase().includes(q)
    );
  }, [users, userSearch]);

  const toggleUser = (id: string) => {
    if (selectedUserIds.includes(id)) {
      onSelectedUserIdsChange(selectedUserIds.filter((x) => x !== id));
    } else {
      onSelectedUserIdsChange([...selectedUserIds, id]);
    }
  };

  return (
    <div className="rounded-lg border border-border bg-elevated/40 p-3 space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <label className="text-[13px] font-semibold text-foreground">{title}</label>
          {helper && <p className="text-[11.5px] text-muted mt-0.5">{helper}</p>}
        </div>
        <select
          aria-label={`${title} update mode`}
          value={mode}
          onChange={(e) => onModeChange(e.target.value)}
          className="h-9 rounded-md border border-border bg-surface px-2.5 text-xs font-medium text-foreground focus:outline-none focus:border-primary"
        >
          {modeOptions.map((opt) => (
            <option key={opt.value} value={opt.value}>
              {opt.label}
            </option>
          ))}
        </select>
      </div>

      {active && (
        <div className="space-y-2 pt-1">
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative flex-1 min-w-[180px]">
              <Search
                className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted"
                aria-hidden
              />
              <input
                type="search"
                value={userSearch}
                onChange={(e) => setUserSearch(e.target.value)}
                placeholder="Search person by name, email, department…"
                aria-label={`Search ${title}`}
                className="h-8 w-full rounded-md border border-border bg-surface pl-8 pr-2.5 text-xs text-foreground placeholder:text-muted focus:outline-none focus:border-primary"
              />
            </div>
            <AppButton
              type="button"
              size="sm"
              variant="ghost"
              onClick={() => {
                const visibleIds = filteredUsers.map((u) => u.id);
                const allChecked =
                  visibleIds.length > 0 && visibleIds.every((id) => selectedUserIds.includes(id));
                if (allChecked) {
                  onSelectedUserIdsChange(selectedUserIds.filter((id) => !visibleIds.includes(id)));
                } else {
                  onSelectedUserIdsChange(Array.from(new Set([...selectedUserIds, ...visibleIds])));
                }
              }}
            >
              {filteredUsers.length > 0 &&
              filteredUsers.every((u) => selectedUserIds.includes(u.id))
                ? "Unselect shown"
                : "Select shown"}
            </AppButton>
            {selectedUserIds.length > 0 && (
              <AppButton
                type="button"
                size="sm"
                variant="ghost"
                onClick={() => onSelectedUserIdsChange([])}
              >
                Clear ({selectedUserIds.length})
              </AppButton>
            )}
          </div>

          <div className="max-h-44 overflow-y-auto rounded-md border border-border bg-surface p-1.5 divide-y divide-border/40">
            {filteredUsers.length === 0 ? (
              <p className="py-4 text-center text-xs text-muted px-2">
                {users.length === 0 && emptyMessage ? emptyMessage : "No matching people."}
              </p>
            ) : (
              filteredUsers.map((u) => {
                const checked = selectedUserIds.includes(u.id);
                const badgeText = badgeTextByUserId?.[u.id];
                return (
                  <label
                    key={u.id}
                    className="flex items-center gap-2.5 rounded px-2 py-1.5 text-xs text-foreground hover:bg-surface-hover cursor-pointer"
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleUser(u.id)}
                      className="h-4 w-4 rounded border-border accent-primary shrink-0"
                    />
                    <span className="font-medium truncate">{u.full_name}</span>
                    {badgeText && (
                      <span className="shrink-0 rounded bg-sunken px-1.5 py-0.5 text-[10.5px] font-medium text-subtle">
                        {badgeText}
                      </span>
                    )}
                    {u.department_name && (
                      <span className="ml-auto shrink-0 text-[11px] text-muted">
                        {u.department_name}
                      </span>
                    )}
                  </label>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
}

function SingleUserRule({
  title,
  helper,
  emptyOptionLabel,
  keepLabel,
  setLabel,
  placeholder,
  mode,
  onModeChange,
  selectedUserId,
  onSelectedUserIdChange,
  users,
  badgeTextByUserId,
}: {
  title: string;
  helper: string;
  emptyOptionLabel?: string;
  keepLabel: string;
  setLabel: string;
  placeholder: string;
  mode: "none" | "set";
  onModeChange: (next: "none" | "set") => void;
  selectedUserId: string;
  onSelectedUserIdChange: (next: string) => void;
  users: BulkMemberUserOption[];
  badgeTextByUserId?: Record<string, string>;
}) {
  return (
    <div className="rounded-lg border border-border bg-elevated/40 p-3 space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <label className="text-[13px] font-semibold text-foreground">{title}</label>
          <p className="text-[11.5px] text-muted mt-0.5">{helper}</p>
        </div>
        <select
          aria-label={`${title} update mode`}
          value={mode}
          onChange={(e) => onModeChange(e.target.value as "none" | "set")}
          className="h-9 rounded-md border border-border bg-surface px-2.5 text-xs font-medium text-foreground focus:outline-none focus:border-primary"
        >
          <option value="none">{keepLabel}</option>
          <option value="set">{setLabel}</option>
        </select>
      </div>
      {mode === "set" && (
        <select
          aria-label={`Select ${title.toLowerCase()}`}
          value={selectedUserId}
          onChange={(e) => onSelectedUserIdChange(e.target.value)}
          disabled={users.length === 0}
          className="h-10 sm:h-9 w-full rounded-md border border-border bg-surface px-3 text-xs text-foreground focus:outline-none focus:border-primary disabled:opacity-60"
        >
          <option value="">
            {users.length === 0 && emptyOptionLabel ? emptyOptionLabel : placeholder}
          </option>
          {users.map((u) => (
            <option key={u.id} value={u.id}>
              {badgeTextByUserId?.[u.id]
                ? `${u.full_name} (${badgeTextByUserId[u.id]})`
                : u.full_name}
            </option>
          ))}
        </select>
      )}
    </div>
  );
}

export default function BulkMembersClient({
  initialData,
}: {
  initialData: {
    error?: string;
    records: BulkMemberRecord[];
    users: BulkMemberUserOption[];
    workspaces: { id: string; name: string; parent_workspace_id: string | null }[];
    eligibleTaskUserIdsByWs?: Record<string, string[]>;
    directMemberUserIdsByWs?: Record<string, string[]>;
    userNamesById?: Record<string, string>;
  };
}) {
  const [records, setRecords] = useState<BulkMemberRecord[]>(initialData.records || []);
  const [users, setUsers] = useState<BulkMemberUserOption[]>(initialData.users || []);
  const [workspaces, setWorkspaces] = useState(initialData.workspaces || []);
  const [eligibleTaskUserIdsByWs, setEligibleTaskUserIdsByWs] = useState<
    Record<string, string[]>
  >(initialData.eligibleTaskUserIdsByWs || {});
  const [directMemberUserIdsByWs, setDirectMemberUserIdsByWs] = useState<
    Record<string, string[]>
  >(initialData.directMemberUserIdsByWs || {});
  const [userNamesById, setUserNamesById] = useState<Record<string, string>>(
    initialData.userNamesById || {}
  );
  const [loading, setLoading] = useState(false);

  const [typeFilter, setTypeFilter] = useState<"ALL" | BulkRecordType>("ALL");
  const [searchQuery, setSearchQuery] = useState("");
  const [workspaceFilterId, setWorkspaceFilterId] = useState("");
  const [subWorkspaceFilterId, setSubWorkspaceFilterId] = useState("");
  const [taskFilterId, setTaskFilterId] = useState("");
  const [personFilterId, setPersonFilterId] = useState("");
  const [pageSize, setPageSize] = useState(50);
  const [currentPage, setCurrentPage] = useState(1);

  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [lastResult, setLastResult] = useState<BulkUpdateMembersResult | null>(null);

  // Modal change state
  const [wsMembersMode, setWsMembersMode] = useState<MultiUpdateMode>("none");
  const [wsMemberIds, setWsMemberIds] = useState<string[]>([]);
  const [wsManagersMode, setWsManagersMode] = useState<"none" | "add" | "remove">("none");
  const [wsManagerIds, setWsManagerIds] = useState<string[]>([]);
  const [wsOwnerMode, setWsOwnerMode] = useState<"none" | "set">("none");
  const [wsOwnerId, setWsOwnerId] = useState("");

  const [taskPrimaryMode, setTaskPrimaryMode] = useState<"none" | "set">("none");
  const [taskPrimaryId, setTaskPrimaryId] = useState("");
  const [taskExecutorsMode, setTaskExecutorsMode] = useState<MultiUpdateMode>("none");
  const [taskExecutorIds, setTaskExecutorIds] = useState<string[]>([]);
  const [taskWatchersMode, setTaskWatchersMode] = useState<MultiUpdateMode>("none");
  const [taskWatcherIds, setTaskWatcherIds] = useState<string[]>([]);

  const userById = useMemo(() => {
    const map = new Map<string, BulkMemberUserOption>();
    users.forEach((u) => map.set(u.id, u));
    return map;
  }, [users]);

  const countsByType = useMemo(() => {
    const counts = { ALL: records.length, WORKSPACE: 0, SUB_WORKSPACE: 0, TASK: 0, SUB_TASK: 0 };
    records.forEach((r) => {
      counts[r.entityType]++;
    });
    return counts;
  }, [records]);

  // Build hierarchical Workspace -> Sub-workspace descendant map for cascading filters
  const { subWorkspaceOptions, subWorkspaceDescendantMap } = useMemo(() => {
    const childrenByParent = new Map<string, { id: string; name: string; parent_workspace_id: string | null }[]>();
    workspaces.forEach((w) => {
      const key = w.parent_workspace_id || "__ROOT__";
      const arr = childrenByParent.get(key) || [];
      arr.push(w);
      childrenByParent.set(key, arr);
    });

    const descMap = new Map<string, Set<string>>();
    const collectDescendants = (id: string, guard = new Set<string>()): Set<string> => {
      if (descMap.has(id)) return descMap.get(id)!;
      const set = new Set<string>([id]);
      if (guard.has(id)) return set;
      guard.add(id);
      const children = childrenByParent.get(id) || [];
      for (const child of children) {
        const sub = collectDescendants(child.id, guard);
        sub.forEach((s) => set.add(s));
      }
      descMap.set(id, set);
      return set;
    };
    workspaces.forEach((w) => collectDescendants(w.id));

    const options: { id: string; label: string }[] = [];
    const visited = new Set<string>();
    const appendTree = (parentId: string, depth: number) => {
      const children = (childrenByParent.get(parentId) || []).slice().sort((a, b) => a.name.localeCompare(b.name));
      for (const child of children) {
        if (visited.has(child.id)) continue;
        visited.add(child.id);
        const prefix = depth > 0 ? `${"— ".repeat(Math.min(depth, 4))}` : "";
        options.push({ id: child.id, label: `${prefix}${child.name}` });
        appendTree(child.id, depth + 1);
      }
    };

    if (workspaceFilterId) {
      appendTree(workspaceFilterId, 0);
    } else {
      const roots = (childrenByParent.get("__ROOT__") || []).slice().sort((a, b) => a.name.localeCompare(b.name));
      for (const r of roots) {
        const directSubs = (childrenByParent.get(r.id) || []).slice().sort((a, b) => a.name.localeCompare(b.name));
        for (const sub of directSubs) {
          if (visited.has(sub.id)) continue;
          visited.add(sub.id);
          options.push({ id: sub.id, label: `${r.name} › ${sub.name}` });
          appendTree(sub.id, 1);
        }
      }
    }

    return { subWorkspaceOptions: options, subWorkspaceDescendantMap: descMap };
  }, [workspaces, workspaceFilterId]);

  const taskOptions = useMemo(() => {
    const allowedSubSet = subWorkspaceFilterId
      ? subWorkspaceDescendantMap.get(subWorkspaceFilterId) || new Set([subWorkspaceFilterId])
      : null;

    return records
      .filter((r) => {
        if (r.entityType !== "TASK") return false;
        if (workspaceFilterId && r.rootWorkspaceId !== workspaceFilterId && r.workspaceId !== workspaceFilterId) {
          return false;
        }
        if (allowedSubSet && !allowedSubSet.has(r.workspaceId)) {
          return false;
        }
        return true;
      })
      .slice()
      .sort((a, b) => a.title.localeCompare(b.title));
  }, [records, workspaceFilterId, subWorkspaceFilterId, subWorkspaceDescendantMap]);

  const filteredRecords = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const allowedSubSet = subWorkspaceFilterId
      ? subWorkspaceDescendantMap.get(subWorkspaceFilterId) || new Set([subWorkspaceFilterId])
      : null;

    return records.filter((r) => {
      if (typeFilter !== "ALL" && r.entityType !== typeFilter) return false;
      if (workspaceFilterId && r.rootWorkspaceId !== workspaceFilterId && r.id !== workspaceFilterId && r.parentId !== workspaceFilterId && r.workspaceId !== workspaceFilterId) {
        return false;
      }
      if (allowedSubSet && !allowedSubSet.has(r.workspaceId) && !allowedSubSet.has(r.id)) {
        return false;
      }
      if (taskFilterId) {
        const matchesTaskTree =
          (r.entityType === "TASK" && r.id === taskFilterId) ||
          (r.entityType === "SUB_TASK" && r.parentId === taskFilterId);
        if (!matchesTaskTree) return false;
      }
      if (personFilterId) {
        const matchesPerson =
          r.primaryUserId === personFilterId ||
          r.memberIds.includes(personFilterId) ||
          r.managerIds.includes(personFilterId) ||
          r.executorIds.includes(personFilterId) ||
          r.watcherIds.includes(personFilterId);
        if (!matchesPerson) return false;
      }
      if (q) {
        const text = `${r.code} ${r.title} ${r.parentLabel} ${r.rootWorkspaceName}`.toLowerCase();
        if (!text.includes(q)) return false;
      }
      return true;
    });
  }, [
    records,
    typeFilter,
    workspaceFilterId,
    subWorkspaceFilterId,
    subWorkspaceDescendantMap,
    taskFilterId,
    personFilterId,
    searchQuery,
  ]);

  const totalPages = Math.max(1, Math.ceil(filteredRecords.length / pageSize));
  const safePage = Math.min(currentPage, totalPages);
  const pagedRecords = useMemo(() => {
    const start = (safePage - 1) * pageSize;
    return filteredRecords.slice(start, start + pageSize);
  }, [filteredRecords, safePage, pageSize]);

  const selectedRecords = useMemo(
    () => records.filter((r) => selectedIds.has(r.id)),
    [records, selectedIds]
  );

  const selectedBreakdown = useMemo(() => {
    const breakdown = { WORKSPACE: 0, SUB_WORKSPACE: 0, TASK: 0, SUB_TASK: 0 };
    selectedRecords.forEach((r) => {
      breakdown[r.entityType]++;
    });
    return breakdown;
  }, [selectedRecords]);

  const hasWorkspaceTarget =
    selectedBreakdown.WORKSPACE > 0 || selectedBreakdown.SUB_WORKSPACE > 0;
  const hasTaskTarget = selectedBreakdown.TASK > 0 || selectedBreakdown.SUB_TASK > 0;

  const selectedWsRecords = useMemo(
    () =>
      selectedRecords.filter(
        (r) => r.entityType === "WORKSPACE" || r.entityType === "SUB_WORKSPACE"
      ),
    [selectedRecords]
  );

  const selectedTaskRecords = useMemo(
    () =>
      selectedRecords.filter(
        (r) => r.entityType === "TASK" || r.entityType === "SUB_TASK"
      ),
    [selectedRecords]
  );

  const resolveUserName = (id: string) =>
    userById.get(id)?.full_name || userNamesById[id] || "User";

  const makeFallbackUserOption = (id: string): BulkMemberUserOption =>
    userById.get(id) || {
      id,
      full_name: userNamesById[id] || "Assigned user",
      email: "",
    };

  // Current members / managers across selected Workspaces (for clean "Remove" lists)
  const wsCurrentMemberUsers = useMemo(() => {
    const idSet = new Set<string>();
    selectedWsRecords.forEach((r) => {
      if (r.primaryUserId) idSet.add(r.primaryUserId);
      r.memberIds.forEach((id) => idSet.add(id));
    });
    return Array.from(idSet)
      .map(makeFallbackUserOption)
      .sort((a, b) => a.full_name.localeCompare(b.full_name));
  }, [selectedWsRecords, userById, userNamesById]);

  const wsCurrentManagerUsers = useMemo(() => {
    const idSet = new Set<string>();
    selectedWsRecords.forEach((r) => {
      if (r.primaryUserId) idSet.add(r.primaryUserId);
      r.managerIds.forEach((id) => idSet.add(id));
    });
    return Array.from(idSet)
      .map(makeFallbackUserOption)
      .sort((a, b) => a.full_name.localeCompare(b.full_name));
  }, [selectedWsRecords, userById, userNamesById]);

  // Task/Sub-task users strictly scoped to their Workspace & Sub-workspace hierarchy
  const {
    taskHierarchyUsers,
    taskHierarchyBadges,
    taskHasMultiWorkspaceSpan,
    taskCurrentExecutorUsers,
    taskCurrentWatcherUsers,
  } = useMemo(() => {
    if (selectedTaskRecords.length === 0) {
      return {
        taskHierarchyUsers: [] as BulkMemberUserOption[],
        taskHierarchyBadges: {} as Record<string, string>,
        taskHasMultiWorkspaceSpan: false,
        taskCurrentExecutorUsers: [] as BulkMemberUserOption[],
        taskCurrentWatcherUsers: [] as BulkMemberUserOption[],
      };
    }

    const totalTasks = selectedTaskRecords.length;
    const distinctWsIds = new Set(
      selectedTaskRecords.map((r) => r.workspaceId).filter(Boolean)
    );
    const hasMissingWorkspace = selectedTaskRecords.some((r) => !r.workspaceId);

    const eligibleCountByUser = new Map<string, number>();
    const directSet = new Set<string>();

    if (hasMissingWorkspace && distinctWsIds.size === 0) {
      users.forEach((u) => eligibleCountByUser.set(u.id, totalTasks));
    } else {
      for (const taskRec of selectedTaskRecords) {
        const wsId = taskRec.workspaceId;
        const eligibleIds = wsId ? eligibleTaskUserIdsByWs[wsId] || [] : [];
        const uniqueForTask = new Set(eligibleIds);
        uniqueForTask.forEach((uid) => {
          eligibleCountByUser.set(uid, (eligibleCountByUser.get(uid) || 0) + 1);
        });
        const directIds = wsId ? directMemberUserIdsByWs[wsId] || [] : [];
        directIds.forEach((uid) => directSet.add(uid));
      }
    }

    const badges: Record<string, string> = {};
    const scopedUsers = users
      .filter((u) => eligibleCountByUser.has(u.id))
      .sort((a, b) => {
        const aCount = eligibleCountByUser.get(a.id) || 0;
        const bCount = eligibleCountByUser.get(b.id) || 0;
        if (bCount !== aCount) return bCount - aCount;
        const aDirect = directSet.has(a.id) ? 1 : 0;
        const bDirect = directSet.has(b.id) ? 1 : 0;
        if (bDirect !== aDirect) return bDirect - aDirect;
        return a.full_name.localeCompare(b.full_name);
      });

    const isMultiWs = distinctWsIds.size > 1;
    for (const u of scopedUsers) {
      const cnt = eligibleCountByUser.get(u.id) || 0;
      if (isMultiWs && cnt < totalTasks) {
        badges[u.id] = `${cnt}/${totalTasks} tasks`;
      } else if (!directSet.has(u.id) && directSet.size > 0) {
        badges[u.id] = "Parent workspace";
      }
    }

    const execSet = new Set<string>();
    const watcherSet = new Set<string>();
    selectedTaskRecords.forEach((r) => {
      r.executorIds.forEach((id) => execSet.add(id));
      r.watcherIds.forEach((id) => watcherSet.add(id));
    });

    return {
      taskHierarchyUsers: scopedUsers,
      taskHierarchyBadges: badges,
      taskHasMultiWorkspaceSpan:
        isMultiWs && scopedUsers.some((u) => (eligibleCountByUser.get(u.id) || 0) < totalTasks),
      taskCurrentExecutorUsers: Array.from(execSet)
        .map(makeFallbackUserOption)
        .sort((a, b) => a.full_name.localeCompare(b.full_name)),
      taskCurrentWatcherUsers: Array.from(watcherSet)
        .map(makeFallbackUserOption)
        .sort((a, b) => a.full_name.localeCompare(b.full_name)),
    };
  }, [
    selectedTaskRecords,
    users,
    eligibleTaskUserIdsByWs,
    directMemberUserIdsByWs,
    userById,
    userNamesById,
  ]);

  const allPagedSelected =
    pagedRecords.length > 0 && pagedRecords.every((r) => selectedIds.has(r.id));

  const toggleRow = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const togglePaged = () => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (allPagedSelected) {
        pagedRecords.forEach((r) => next.delete(r.id));
      } else {
        pagedRecords.forEach((r) => next.add(r.id));
      }
      return next;
    });
  };

  const resetModalForm = () => {
    setWsMembersMode("none");
    setWsMemberIds([]);
    setWsManagersMode("none");
    setWsManagerIds([]);
    setWsOwnerMode("none");
    setWsOwnerId("");
    setTaskPrimaryMode("none");
    setTaskPrimaryId("");
    setTaskExecutorsMode("none");
    setTaskExecutorIds([]);
    setTaskWatchersMode("none");
    setTaskWatcherIds([]);
  };

  const reloadData = async () => {
    setLoading(true);
    try {
      const fresh = await fetchBulkMembersConsoleData();
      if (fresh.error) {
        toast.error(fresh.error);
        return;
      }
      setRecords(fresh.records);
      setUsers(fresh.users);
      setWorkspaces(fresh.workspaces);
      setEligibleTaskUserIdsByWs(fresh.eligibleTaskUserIdsByWs || {});
      setDirectMemberUserIdsByWs(fresh.directMemberUserIdsByWs || {});
      setUserNamesById(fresh.userNamesById || {});
      const validIds = new Set(fresh.records.map((r) => r.id));
      setSelectedIds((prev) => new Set(Array.from(prev).filter((id) => validIds.has(id))));
    } catch (err: any) {
      toast.error(err?.message || "Failed to refresh records");
    } finally {
      setLoading(false);
    }
  };

  const hasMultiEffect = (mode: string, ids: string[]) =>
    mode === "replace" || ((mode === "add" || mode === "remove") && ids.length > 0);

  const hasAnyPendingChange = useMemo(() => {
    const wsPending =
      hasWorkspaceTarget &&
      (hasMultiEffect(wsMembersMode, wsMemberIds) ||
        hasMultiEffect(wsManagersMode, wsManagerIds) ||
        (wsOwnerMode === "set" && Boolean(wsOwnerId)));
    const taskPending =
      hasTaskTarget &&
      ((taskPrimaryMode === "set" && Boolean(taskPrimaryId)) ||
        hasMultiEffect(taskExecutorsMode, taskExecutorIds) ||
        hasMultiEffect(taskWatchersMode, taskWatcherIds));
    return wsPending || taskPending;
  }, [
    hasWorkspaceTarget,
    wsMembersMode,
    wsManagersMode,
    wsOwnerMode,
    wsOwnerId,
    hasTaskTarget,
    taskPrimaryMode,
    taskPrimaryId,
    taskExecutorsMode,
    taskWatchersMode,
  ]);

  const handleApplyUpdate = async () => {
    if (selectedRecords.length === 0 || !hasAnyPendingChange) return;

    setSubmitting(true);
    try {
      const res = await bulkUpdateMembersAction({
        targets: selectedRecords.map((r) => ({ id: r.id, entityType: r.entityType })),
        workspaceChanges: hasWorkspaceTarget
          ? {
              membersMode: wsMembersMode,
              memberIds: wsMemberIds,
              managersMode: wsManagersMode,
              managerIds: wsManagerIds,
              ownerMode: wsOwnerMode,
              ownerId: wsOwnerId || undefined,
            }
          : undefined,
        taskChanges: hasTaskTarget
          ? {
              primaryMode: taskPrimaryMode,
              primaryAssigneeId: taskPrimaryId || undefined,
              executorsMode: taskExecutorsMode,
              executorIds: taskExecutorIds,
              watchersMode: taskWatchersMode,
              watcherIds: taskWatcherIds,
            }
          : undefined,
      });

      if (res.error) {
        toast.error(res.error);
        return;
      }

      setLastResult(res);
      const unchangedNote =
        res.unchangedCount && res.unchangedCount > 0
          ? ` (${res.unchangedCount} already matched)`
          : "";
      if (res.errors.length === 0) {
        if (res.updatedCount === 0 && (res.unchangedCount || 0) > 0) {
          toast.info(`No changes needed — ${res.unchangedCount} record(s) already matched.`);
        } else {
          toast.success(`Updated members on ${res.updatedCount} record(s)${unchangedNote}.`);
        }
        setIsModalOpen(false);
        resetModalForm();
        setSelectedIds(new Set());
      } else {
        toast.warning(
          `Updated ${res.updatedCount} record(s); ${res.errors.length} could not be updated${unchangedNote}.`
        );
        setIsModalOpen(false);
      }

      await reloadData();
    } catch (err: any) {
      toast.error(err?.message || "Bulk member update failed");
    } finally {
      setSubmitting(false);
    }
  };

  const formatNamesSummary = (ids: string[]) => {
    if (ids.length === 0) return "None";
    const names = ids.map((id) => resolveUserName(id));
    if (names.length <= 2) return names.join(", ");
    return `${names.slice(0, 2).join(", ")} +${names.length - 2}`;
  };

  const selectedSummaryLabel = useMemo(() => {
    const parts: string[] = [];
    if (selectedBreakdown.WORKSPACE > 0) parts.push(`${selectedBreakdown.WORKSPACE} Workspace${selectedBreakdown.WORKSPACE > 1 ? "s" : ""}`);
    if (selectedBreakdown.SUB_WORKSPACE > 0) parts.push(`${selectedBreakdown.SUB_WORKSPACE} Sub-workspace${selectedBreakdown.SUB_WORKSPACE > 1 ? "s" : ""}`);
    if (selectedBreakdown.TASK > 0) parts.push(`${selectedBreakdown.TASK} Task${selectedBreakdown.TASK > 1 ? "s" : ""}`);
    if (selectedBreakdown.SUB_TASK > 0) parts.push(`${selectedBreakdown.SUB_TASK} Sub-task${selectedBreakdown.SUB_TASK > 1 ? "s" : ""}`);
    return parts.join(" · ");
  }, [selectedBreakdown]);

  if (initialData.error && records.length === 0) {
    return (
      <div className="space-y-4">
        <PageHeader
          title="Bulk update members"
          breadcrumbs={[
            { label: "Workspaces", href: "/workspaces" },
            { label: "Bulk update members" },
          ]}
        />
        <EmptyState title="Unable to load records" description={initialData.error} />
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <PageHeader
        title="Bulk update members"
        description="Select Workspaces, Sub-workspaces, Tasks, or Sub-tasks to update Owners, Managers, Members, Executives, or Watchers in bulk."
        breadcrumbs={[
          { label: "Workspaces", href: "/workspaces" },
          { label: "Bulk update members" },
        ]}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <AppButton
              type="button"
              variant="ghost"
              size="sm"
              onClick={reloadData}
              disabled={loading}
              leftIcon={<RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />}
            >
              Refresh
            </AppButton>
            <AppButton
              type="button"
              variant="primary"
              disabled={selectedRecords.length === 0}
              leftIcon={<Users className="h-4 w-4" />}
              onClick={() => {
                resetModalForm();
                setIsModalOpen(true);
              }}
            >
              Update members {selectedRecords.length > 0 ? `(${selectedRecords.length})` : ""}
            </AppButton>
          </div>
        }
      />

      {lastResult && (lastResult.errors.length > 0 || lastResult.warnings.length > 0) && (
        <div
          role="status"
          className="rounded-lg border border-warning-border bg-warning-soft/50 p-3 text-xs text-foreground space-y-2"
        >
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-center gap-2 font-semibold">
              <AlertTriangle className="h-4 w-4 text-warning-text shrink-0" aria-hidden />
              <span>
                Last update: {lastResult.updatedCount} succeeded
                {lastResult.skippedCount > 0 ? `, ${lastResult.skippedCount} skipped` : ""}
              </span>
            </div>
            <AppButton
              type="button"
              size="icon-sm"
              variant="ghost"
              aria-label="Dismiss result summary"
              onClick={() => setLastResult(null)}
            >
              <X className="h-4 w-4" />
            </AppButton>
          </div>
          {lastResult.errors.length > 0 && (
            <ul className="list-disc pl-5 space-y-0.5 text-danger-text">
              {lastResult.errors.map((err) => (
                <li key={`${err.id}-${err.reason}`}>
                  <span className="font-semibold">{err.label}:</span> {err.reason}
                </li>
              ))}
            </ul>
          )}
          {lastResult.warnings.length > 0 && (
            <ul className="list-disc pl-5 space-y-0.5 text-warning-text">
              {lastResult.warnings.map((w) => (
                <li key={`${w.id}-${w.reason}`}>
                  <span className="font-semibold">{w.label}:</span> {w.reason}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {/* Type Tabs + Filter Toolbar */}
      <div className="theme-card-structural rounded-xl border border-border p-3 space-y-3">
        <div
          role="tablist"
          aria-label="Record type"
          className="flex flex-wrap items-center gap-1.5"
        >
          {(["ALL", "WORKSPACE", "SUB_WORKSPACE", "TASK", "SUB_TASK"] as const).map((key) => {
            const active = typeFilter === key;
            const label = key === "ALL" ? "All records" : TYPE_META[key].plural;
            return (
              <AppButton
                key={key}
                type="button"
                size="sm"
                variant={active ? "primary" : "secondary"}
                onClick={() => {
                  setTypeFilter(key);
                  setCurrentPage(1);
                }}
              >
                {label}
                <span className="ml-1.5 rounded bg-black/10 px-1.5 py-0.5 text-[11px] tabular-nums dark:bg-white/15">
                  {countsByType[key]}
                </span>
              </AppButton>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative flex-1 min-w-[220px]">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted"
              aria-hidden
            />
            <input
              type="search"
              aria-label="Search workspaces and tasks"
              placeholder="Search code, title, parent workspace…"
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setCurrentPage(1);
              }}
              className="h-10 sm:h-9 w-full rounded-lg border border-border bg-surface pl-9 pr-3 text-xs text-foreground placeholder:text-muted focus:outline-none focus:border-primary"
            />
          </div>

          <select
            aria-label="Filter by workspace"
            value={workspaceFilterId}
            onChange={(e) => {
              setWorkspaceFilterId(e.target.value);
              setSubWorkspaceFilterId("");
              setTaskFilterId("");
              setCurrentPage(1);
            }}
            className="h-10 sm:h-9 w-full sm:w-auto max-w-full sm:max-w-[210px] rounded-lg border border-border bg-surface px-3 text-xs font-medium text-foreground focus:outline-none focus:border-primary"
          >
            <option value="">All workspaces</option>
            {workspaces
              .filter((w) => !w.parent_workspace_id)
              .map((w) => (
                <option key={w.id} value={w.id}>
                  {w.name}
                </option>
              ))}
          </select>

          <select
            aria-label="Filter by sub-workspace"
            value={subWorkspaceFilterId}
            disabled={subWorkspaceOptions.length === 0}
            onChange={(e) => {
              setSubWorkspaceFilterId(e.target.value);
              setTaskFilterId("");
              setCurrentPage(1);
            }}
            className="h-10 sm:h-9 w-full sm:w-auto max-w-full sm:max-w-[230px] rounded-lg border border-border bg-surface px-3 text-xs font-medium text-foreground focus:outline-none focus:border-primary disabled:opacity-50"
          >
            <option value="">
              {subWorkspaceOptions.length === 0 ? "No sub-workspaces" : "All sub-workspaces"}
            </option>
            {subWorkspaceOptions.map((sw) => (
              <option key={sw.id} value={sw.id}>
                {sw.label}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by task"
            value={taskFilterId}
            disabled={taskOptions.length === 0}
            onChange={(e) => {
              setTaskFilterId(e.target.value);
              setCurrentPage(1);
            }}
            className="h-10 sm:h-9 w-full sm:w-auto max-w-full sm:max-w-[240px] rounded-lg border border-border bg-surface px-3 text-xs font-medium text-foreground focus:outline-none focus:border-primary disabled:opacity-50"
          >
            <option value="">
              {taskOptions.length === 0 ? "No tasks available" : "All tasks"}
            </option>
            {taskOptions.map((t) => (
              <option key={t.id} value={t.id}>
                {t.code ? `${t.code} · ${t.title}` : t.title}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by current member"
            value={personFilterId}
            onChange={(e) => {
              setPersonFilterId(e.target.value);
              setCurrentPage(1);
            }}
            className="h-10 sm:h-9 w-full sm:w-auto max-w-full sm:max-w-[210px] rounded-lg border border-border bg-surface px-3 text-xs font-medium text-foreground focus:outline-none focus:border-primary"
          >
            <option value="">All current members</option>
            {users.map((u) => (
              <option key={u.id} value={u.id}>
                {u.full_name}
              </option>
            ))}
          </select>

          {(searchQuery || workspaceFilterId || subWorkspaceFilterId || taskFilterId || personFilterId || typeFilter !== "ALL") && (
            <AppButton
              type="button"
              size="sm"
              variant="ghost"
              onClick={() => {
                setTypeFilter("ALL");
                setSearchQuery("");
                setWorkspaceFilterId("");
                setSubWorkspaceFilterId("");
                setTaskFilterId("");
                setPersonFilterId("");
                setCurrentPage(1);
              }}
            >
              Reset filters
            </AppButton>
          )}
        </div>

        {/* Selection strip */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-border/60 text-xs text-subtle">
          <div className="flex flex-wrap items-center gap-2">
            <span>
              Showing <strong className="text-foreground">{filteredRecords.length}</strong> record(s)
            </span>
            {filteredRecords.length > 0 && (
              <AppButton
                type="button"
                size="sm"
                variant="ghost"
                onClick={() => {
                  const allFilteredSelected = filteredRecords.every((r) => selectedIds.has(r.id));
                  setSelectedIds((prev) => {
                    const next = new Set(prev);
                    if (allFilteredSelected) {
                      filteredRecords.forEach((r) => next.delete(r.id));
                    } else {
                      filteredRecords.forEach((r) => next.add(r.id));
                    }
                    return next;
                  });
                }}
              >
                {filteredRecords.every((r) => selectedIds.has(r.id))
                  ? `Deselect filtered (${filteredRecords.length})`
                  : `Select all filtered (${filteredRecords.length})`}
              </AppButton>
            )}
          </div>

          {selectedRecords.length > 0 && (
            <div className="flex flex-wrap items-center gap-2">
              <AppBadge size="sm" variant="info">
                Selected {selectedRecords.length}: {selectedSummaryLabel}
              </AppBadge>
              <AppButton
                type="button"
                size="sm"
                variant="ghost"
                onClick={() => setSelectedIds(new Set())}
              >
                Clear selection
              </AppButton>
            </div>
          )}
        </div>
      </div>

      {/* Results List (Mobile Cards + Desktop Table) */}
      {filteredRecords.length === 0 ? (
        <EmptyState
          kind="no-results"
          title="No matching records"
          description="Try clearing your filters or check that you have edit permissions on these Workspaces or Tasks."
        />
      ) : (
        <>
          {/* Mobile View (< 1024px) */}
          <ul className="space-y-2.5 lg:hidden">
            {pagedRecords.map((r) => {
              const meta = TYPE_META[r.entityType];
              const Icon = meta.icon;
              const isSelected = selectedIds.has(r.id);
              const isWs = r.entityType === "WORKSPACE" || r.entityType === "SUB_WORKSPACE";

              return (
                <li
                  key={`${r.entityType}-${r.id}`}
                  onClick={() => toggleRow(r.id)}
                  className={`theme-card-structural cursor-pointer rounded-xl border p-3.5 space-y-2.5 transition-colors ${
                    isSelected ? "border-primary ring-1 ring-primary" : "border-border"
                  }`}
                >
                  <div className="flex items-start gap-2.5">
                    <input
                      type="checkbox"
                      checked={isSelected}
                      onChange={() => toggleRow(r.id)}
                      onClick={(e) => e.stopPropagation()}
                      aria-label={`Select ${r.title}`}
                      className="mt-0.5 h-5 w-5 rounded border-border accent-primary shrink-0"
                    />
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span
                          className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-semibold ${meta.badgeTone}`}
                        >
                          <Icon className="h-3 w-3" aria-hidden />
                          {meta.label}
                        </span>
                        {r.code && (
                          <span className="font-mono text-[11px] text-muted">{r.code}</span>
                        )}
                      </div>
                      <div className="font-semibold text-sm text-foreground break-words">
                        {r.title}
                      </div>
                      <div className="text-xs text-muted truncate">{r.parentLabel}</div>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 gap-1.5 pt-2 border-t border-border/60 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-muted">{isWs ? "Owner:" : "Primary:"}</span>
                      <span className="font-medium text-foreground truncate">
                        {r.primaryUserId ? resolveUserName(r.primaryUserId) : "Unassigned"}
                      </span>
                    </div>
                    {isWs ? (
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-muted">Members ({r.memberIds.length}):</span>
                        <span className="text-foreground truncate max-w-[65%]">
                          {formatNamesSummary(r.memberIds)}
                        </span>
                      </div>
                    ) : (
                      <>
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-muted">Executives ({r.executorIds.length}):</span>
                          <span className="text-foreground truncate max-w-[65%]">
                            {formatNamesSummary(r.executorIds)}
                          </span>
                        </div>
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-muted">Watchers ({r.watcherIds.length}):</span>
                          <span className="text-foreground truncate max-w-[65%]">
                            {formatNamesSummary(r.watcherIds)}
                          </span>
                        </div>
                      </>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>

          {/* Desktop Table (>= 1024px) */}
          <div className="hidden lg:block">
            <AppTableContainer>
              <AppTable>
                <AppTableHeader>
                  <AppTableRow>
                    <AppTableHead className="w-11">
                      <input
                        type="checkbox"
                        aria-label="Select all on current page"
                        checked={allPagedSelected}
                        onChange={togglePaged}
                        className="h-4 w-4 rounded border-border accent-primary"
                      />
                    </AppTableHead>
                    <AppTableHead>Record & Type</AppTableHead>
                    <AppTableHead>Hierarchy / Parent</AppTableHead>
                    <AppTableHead>Owner / Primary Assignee</AppTableHead>
                    <AppTableHead>Current Members / Executives / Watchers</AppTableHead>
                    <AppTableHead>Status</AppTableHead>
                  </AppTableRow>
                </AppTableHeader>
                <AppTableBody>
                  {pagedRecords.map((r) => {
                    const meta = TYPE_META[r.entityType];
                    const Icon = meta.icon;
                    const isSelected = selectedIds.has(r.id);
                    const isWs = r.entityType === "WORKSPACE" || r.entityType === "SUB_WORKSPACE";
                    const primaryUser = r.primaryUserId ? userById.get(r.primaryUserId) : null;

                    return (
                      <AppTableRow
                        key={`${r.entityType}-${r.id}`}
                        data-state={isSelected ? "selected" : undefined}
                        onClick={() => toggleRow(r.id)}
                        className="cursor-pointer hover:bg-surface-hover"
                      >
                        <AppTableCell onClick={(e) => e.stopPropagation()}>
                          <input
                            type="checkbox"
                            aria-label={`Select ${r.title}`}
                            checked={isSelected}
                            onChange={() => toggleRow(r.id)}
                            className="h-4 w-4 rounded border-border accent-primary"
                          />
                        </AppTableCell>

                        <AppTableCell className="max-w-[300px]">
                          <div className="flex items-start gap-2">
                            <span
                              className={`mt-0.5 inline-flex shrink-0 items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-semibold ${meta.badgeTone}`}
                            >
                              <Icon className="h-3 w-3" aria-hidden />
                              {meta.label}
                            </span>
                            <div className="min-w-0">
                              <div className="font-medium text-foreground truncate" title={r.title}>
                                {r.title}
                              </div>
                              {r.code && (
                                <div className="font-mono text-[11px] text-muted">{r.code}</div>
                              )}
                            </div>
                          </div>
                        </AppTableCell>

                        <AppTableCell className="max-w-[220px] text-xs text-subtle">
                          <span className="truncate block" title={r.parentLabel}>
                            {r.parentLabel}
                          </span>
                        </AppTableCell>

                        <AppTableCell>
                          <div className="flex flex-col gap-0.5">
                            <span className="text-[11px] text-muted">
                              {isWs ? "Owner" : "Primary"}
                            </span>
                            <UserCell
                              name={
                                primaryUser?.full_name ||
                                (r.primaryUserId ? resolveUserName(r.primaryUserId) : null)
                              }
                              emptyLabel="Unassigned"
                            />
                          </div>
                        </AppTableCell>

                        <AppTableCell className="max-w-[320px] text-xs">
                          {isWs ? (
                            <div className="space-y-1">
                              <div className="flex flex-wrap items-center gap-1">
                                <span className="font-medium text-muted">
                                  Members ({r.memberIds.length}):
                                </span>
                                <span className="text-foreground">
                                  {formatNamesSummary(r.memberIds)}
                                </span>
                              </div>
                              {r.managerIds.length > 0 && (
                                <div className="flex flex-wrap items-center gap-1 text-[11px] text-subtle">
                                  <span>Managers ({r.managerIds.length}):</span>
                                  <span>{formatNamesSummary(r.managerIds)}</span>
                                </div>
                              )}
                            </div>
                          ) : (
                            <div className="space-y-1">
                              <div className="flex flex-wrap items-center gap-1">
                                <span className="font-medium text-muted">
                                  Executives ({r.executorIds.length}):
                                </span>
                                <span className="text-foreground">
                                  {formatNamesSummary(r.executorIds)}
                                </span>
                              </div>
                              <div className="flex flex-wrap items-center gap-1 text-[11px] text-subtle">
                                <span>Watchers ({r.watcherIds.length}):</span>
                                <span>{formatNamesSummary(r.watcherIds)}</span>
                              </div>
                            </div>
                          )}
                        </AppTableCell>

                        <AppTableCell>
                          {r.statusName ? (
                            <StatusBadge status={r.statusName} />
                          ) : (
                            <span className="text-muted text-xs">—</span>
                          )}
                        </AppTableCell>
                      </AppTableRow>
                    );
                  })}
                </AppTableBody>
              </AppTable>
            </AppTableContainer>
          </div>

          {/* Pagination */}
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-surface px-3 py-2 text-xs text-muted">
            <div className="flex flex-wrap items-center gap-2">
              <span className="tabular-nums">
                Showing {(safePage - 1) * pageSize + 1}–
                {Math.min(safePage * pageSize, filteredRecords.length)} of {filteredRecords.length}
              </span>
              <label className="inline-flex items-center gap-1.5">
                Rows:
                <select
                  value={pageSize}
                  onChange={(e) => {
                    setPageSize(Number(e.target.value));
                    setCurrentPage(1);
                  }}
                  className="h-7 rounded border border-border bg-surface px-1.5 text-xs text-foreground"
                >
                  <option value={25}>25</option>
                  <option value={50}>50</option>
                  <option value={100}>100</option>
                </select>
              </label>
            </div>
            <div className="flex items-center gap-2">
              <AppButton
                type="button"
                size="sm"
                variant="secondary"
                disabled={safePage <= 1}
                onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
              >
                Previous
              </AppButton>
              <span className="font-medium text-foreground tabular-nums">
                Page {safePage} / {totalPages}
              </span>
              <AppButton
                type="button"
                size="sm"
                variant="secondary"
                disabled={safePage >= totalPages}
                onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
              >
                Next
              </AppButton>
            </div>
          </div>
        </>
      )}

      {/* Bulk Update Members Modal */}
      {isModalOpen && (
        <div
          className="fixed inset-0 z-[var(--z-modal)] flex items-center justify-center bg-[var(--overlay)] p-4"
          role="presentation"
          onClick={() => !submitting && setIsModalOpen(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="bulk-members-dialog-title"
            onClick={(e) => e.stopPropagation()}
            className="flex w-full max-w-2xl max-h-[calc(100dvh-2rem)] flex-col overflow-hidden rounded-xl border border-border bg-surface text-foreground shadow-xl"
          >
            <div className="flex items-start justify-between gap-3 border-b border-border px-5 py-4">
              <div>
                <h2 id="bulk-members-dialog-title" className="text-base font-semibold text-heading">
                  Bulk update members
                </h2>
                <p className="mt-0.5 text-xs text-muted">{selectedSummaryLabel}</p>
              </div>
              <AppButton
                type="button"
                size="icon-sm"
                variant="ghost"
                aria-label="Close"
                disabled={submitting}
                onClick={() => setIsModalOpen(false)}
              >
                <X className="h-4 w-4" />
              </AppButton>
            </div>

            <div className="flex-1 overflow-y-auto p-5 space-y-5">
              {hasWorkspaceTarget && (
                <section className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-1.5">
                    <h3 className="text-sm font-semibold text-heading flex items-center gap-1.5">
                      <Folder className="h-4 w-4 text-accent-soft-text" aria-hidden />
                      Workspaces & Sub-workspaces (
                      {selectedBreakdown.WORKSPACE + selectedBreakdown.SUB_WORKSPACE})
                    </h3>
                    <span className="text-[11px] text-muted">
                      Sub-workspace additions auto-enroll in parent workspaces
                    </span>
                  </div>

                  <UserChecklistRule
                    title="Workspace members"
                    helper="Add, remove, or replace enrolled workspace members."
                    emptyMessage="No current members on the selected workspace(s)."
                    mode={wsMembersMode}
                    onModeChange={(next) => {
                      const nextMode = next as MultiUpdateMode;
                      setWsMembersMode(nextMode);
                      if (nextMode === "remove") {
                        const allowed = new Set(wsCurrentMemberUsers.map((u) => u.id));
                        setWsMemberIds((prev) => prev.filter((id) => allowed.has(id)));
                      }
                    }}
                    modeOptions={MULTI_MODE_OPTIONS}
                    selectedUserIds={wsMemberIds}
                    onSelectedUserIdsChange={setWsMemberIds}
                    users={wsMembersMode === "remove" ? wsCurrentMemberUsers : users}
                  />

                  <UserChecklistRule
                    title="Workspace managers"
                    helper="Promote members to manager (adds to workspace if needed) or demote back to member."
                    emptyMessage="No current managers on the selected workspace(s)."
                    mode={wsManagersMode}
                    onModeChange={(next) => {
                      const nextMode = next as "none" | "add" | "remove";
                      setWsManagersMode(nextMode);
                      if (nextMode === "remove") {
                        const allowed = new Set(wsCurrentManagerUsers.map((u) => u.id));
                        setWsManagerIds((prev) => prev.filter((id) => allowed.has(id)));
                      }
                    }}
                    modeOptions={MANAGER_MODE_OPTIONS}
                    selectedUserIds={wsManagerIds}
                    onSelectedUserIdsChange={setWsManagerIds}
                    users={wsManagersMode === "remove" ? wsCurrentManagerUsers : users}
                  />

                  <SingleUserRule
                    title="Workspace owner"
                    helper="Optionally transfer ownership and ensure manager access."
                    keepLabel="Keep current owner"
                    setLabel="Set new owner"
                    placeholder="Select workspace owner…"
                    mode={wsOwnerMode}
                    onModeChange={setWsOwnerMode}
                    selectedUserId={wsOwnerId}
                    onSelectedUserIdChange={setWsOwnerId}
                    users={users}
                  />
                </section>
              )}

              {hasTaskTarget && (
                <section className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-1.5">
                    <h3 className="text-sm font-semibold text-heading flex items-center gap-1.5">
                      <UserCheck className="h-4 w-4 text-accent-soft-text" aria-hidden />
                      Tasks & Sub-tasks (
                      {selectedBreakdown.TASK + selectedBreakdown.SUB_TASK})
                    </h3>
                    <span className="text-[11px] text-muted">
                      Scoped to Workspace / Sub-workspace members ({taskHierarchyUsers.length} eligible)
                    </span>
                  </div>

                  {taskHasMultiWorkspaceSpan && (
                    <div className="rounded-lg border border-info-border bg-info-soft/40 px-3 py-2 text-[11.5px] text-foreground">
                      Selected tasks belong to different Workspaces. Users marked{" "}
                      <span className="font-semibold">k/n tasks</span> only update tasks where
                      they are Workspace / Sub-workspace members.
                    </div>
                  )}

                  <SingleUserRule
                    title="Primary assignee"
                    helper="Only members of the selected tasks' Workspace / Sub-workspace hierarchy can be assigned."
                    emptyOptionLabel="No members in selected tasks' workspace hierarchy"
                    keepLabel="Keep current primary"
                    setLabel="Set primary assignee"
                    placeholder="Select primary assignee…"
                    mode={taskPrimaryMode}
                    onModeChange={(next) => {
                      setTaskPrimaryMode(next);
                      if (next === "set" && taskPrimaryId && !taskHierarchyUsers.some((u) => u.id === taskPrimaryId)) {
                        setTaskPrimaryId("");
                      }
                    }}
                    selectedUserId={taskPrimaryId}
                    onSelectedUserIdChange={setTaskPrimaryId}
                    users={taskHierarchyUsers}
                    badgeTextByUserId={taskHierarchyBadges}
                  />

                  <UserChecklistRule
                    title="Executives"
                    helper="Add, remove, or replace executives (only Workspace / Sub-workspace hierarchy members for additions)."
                    emptyMessage={
                      taskExecutorsMode === "remove"
                        ? "No executives are currently assigned on the selected task(s)."
                        : "No eligible members in the selected tasks' Workspace / Sub-workspace hierarchy."
                    }
                    mode={taskExecutorsMode}
                    onModeChange={(next) => {
                      const nextMode = next as MultiUpdateMode;
                      setTaskExecutorsMode(nextMode);
                      const pool = nextMode === "remove" ? taskCurrentExecutorUsers : taskHierarchyUsers;
                      const allowed = new Set(pool.map((u) => u.id));
                      setTaskExecutorIds((prev) => prev.filter((id) => allowed.has(id)));
                    }}
                    modeOptions={MULTI_MODE_OPTIONS}
                    selectedUserIds={taskExecutorIds}
                    onSelectedUserIdsChange={setTaskExecutorIds}
                    users={taskExecutorsMode === "remove" ? taskCurrentExecutorUsers : taskHierarchyUsers}
                    badgeTextByUserId={taskExecutorsMode === "remove" ? undefined : taskHierarchyBadges}
                  />

                  <UserChecklistRule
                    title="Watchers"
                    helper="Add, remove, or replace watchers (only Workspace / Sub-workspace hierarchy members for additions)."
                    emptyMessage={
                      taskWatchersMode === "remove"
                        ? "No watchers are currently assigned on the selected task(s)."
                        : "No eligible members in the selected tasks' Workspace / Sub-workspace hierarchy."
                    }
                    mode={taskWatchersMode}
                    onModeChange={(next) => {
                      const nextMode = next as MultiUpdateMode;
                      setTaskWatchersMode(nextMode);
                      const pool = nextMode === "remove" ? taskCurrentWatcherUsers : taskHierarchyUsers;
                      const allowed = new Set(pool.map((u) => u.id));
                      setTaskWatcherIds((prev) => prev.filter((id) => allowed.has(id)));
                    }}
                    modeOptions={MULTI_MODE_OPTIONS}
                    selectedUserIds={taskWatcherIds}
                    onSelectedUserIdsChange={setTaskWatcherIds}
                    users={taskWatchersMode === "remove" ? taskCurrentWatcherUsers : taskHierarchyUsers}
                    badgeTextByUserId={taskWatchersMode === "remove" ? undefined : taskHierarchyBadges}
                  />
                </section>
              )}
            </div>

            <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2 border-t border-border bg-elevated/30 px-5 py-3.5">
              <AppButton
                type="button"
                variant="secondary"
                disabled={submitting}
                onClick={() => setIsModalOpen(false)}
              >
                Cancel
              </AppButton>
              <AppButton
                type="button"
                variant="primary"
                disabled={!hasAnyPendingChange || submitting}
                onClick={handleApplyUpdate}
                leftIcon={
                  submitting ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <CheckCircle2 className="h-4 w-4" />
                  )
                }
              >
                {submitting ? "Updating…" : `Apply to ${selectedRecords.length} record(s)`}
              </AppButton>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
