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
];

type UserBadgeTone = "primary" | "executor" | "watcher" | "member" | "neutral";

interface UserBadge {
  label: string;
  tone?: UserBadgeTone;
}

const BADGE_TONE_CLASSES: Record<UserBadgeTone, string> = {
  primary: "bg-accent-soft text-accent-soft-text",
  executor: "bg-info-soft text-info-text border border-info-border",
  watcher: "bg-warning-soft text-warning-text border border-warning-border",
  member: "bg-success-soft text-success-text border border-success-border",
  neutral: "bg-sunken text-subtle",
};

function UserChecklistRule({
  title,
  helper,
  emptyMessage,
  activeNotice,
  mode,
  onModeChange,
  modeOptions,
  selectedUserIds,
  onSelectedUserIdsChange,
  users,
  badgesByUserId,
  disabledUserIds,
}: {
  title: string;
  helper?: string;
  emptyMessage?: string;
  activeNotice?: string | null;
  mode: string;
  onModeChange: (next: string) => void;
  modeOptions: { value: string; label: string }[];
  selectedUserIds: string[];
  onSelectedUserIdsChange: (next: string[]) => void;
  users: BulkMemberUserOption[];
  badgesByUserId?: Record<string, UserBadge[]>;
  disabledUserIds?: Set<string>;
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

  const selectableVisibleIds = useMemo(
    () => filteredUsers.filter((u) => !disabledUserIds?.has(u.id)).map((u) => u.id),
    [filteredUsers, disabledUserIds]
  );

  const toggleUser = (id: string) => {
    if (disabledUserIds?.has(id)) return;
    if (selectedUserIds.includes(id)) {
      onSelectedUserIdsChange(selectedUserIds.filter((x) => x !== id));
    } else {
      onSelectedUserIdsChange([...selectedUserIds, id]);
    }
  };

  return (
    <div className="rounded-lg border border-border bg-elevated/40 p-3 space-y-2.5">
      <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-2.5">
        <div className="min-w-0 flex-1">
          <label className="text-[13px] font-semibold text-foreground">{title}</label>
          {helper && <p className="text-[11.5px] text-muted mt-0.5">{helper}</p>}
        </div>
        <select
          aria-label={`${title} update mode`}
          value={mode}
          onChange={(e) => onModeChange(e.target.value)}
          className="h-10 sm:h-9 w-full sm:w-auto sm:min-w-[175px] shrink-0 rounded-md border border-border bg-surface px-2.5 text-xs font-medium text-foreground focus:outline-none focus:border-primary"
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
          {activeNotice && (
            <p className="rounded-md bg-sunken/70 px-2.5 py-1.5 text-[11px] text-subtle">
              {activeNotice}
            </p>
          )}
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
              disabled={selectableVisibleIds.length === 0}
              onClick={() => {
                const allChecked =
                  selectableVisibleIds.length > 0 &&
                  selectableVisibleIds.every((id) => selectedUserIds.includes(id));
                if (allChecked) {
                  onSelectedUserIdsChange(
                    selectedUserIds.filter((id) => !selectableVisibleIds.includes(id))
                  );
                } else {
                  onSelectedUserIdsChange(
                    Array.from(new Set([...selectedUserIds, ...selectableVisibleIds]))
                  );
                }
              }}
            >
              {selectableVisibleIds.length > 0 &&
              selectableVisibleIds.every((id) => selectedUserIds.includes(id))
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

          <div className="max-h-48 overflow-y-auto rounded-md border border-border bg-surface p-1.5 divide-y divide-border/40">
            {filteredUsers.length === 0 ? (
              <p className="py-4 text-center text-xs text-muted px-2">
                {users.length === 0 && emptyMessage ? emptyMessage : "No matching people."}
              </p>
            ) : (
              filteredUsers.map((u) => {
                const isDisabled = Boolean(disabledUserIds?.has(u.id));
                const checked = !isDisabled && selectedUserIds.includes(u.id);
                const badges = badgesByUserId?.[u.id] || [];
                return (
                  <label
                    key={u.id}
                    className={`flex flex-wrap items-center gap-2 rounded px-2 py-1.5 text-xs text-foreground ${
                      isDisabled
                        ? "opacity-60 cursor-not-allowed bg-elevated/30"
                        : "hover:bg-surface-hover cursor-pointer"
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      disabled={isDisabled}
                      onChange={() => toggleUser(u.id)}
                      className="h-4 w-4 rounded border-border accent-primary shrink-0 disabled:cursor-not-allowed"
                    />
                    <span className="font-medium truncate max-w-[190px] sm:max-w-[230px]">
                      {u.full_name}
                    </span>
                    {badges.map((b, idx) => (
                      <span
                        key={`${u.id}-${b.label}-${idx}`}
                        className={`shrink-0 rounded px-1.5 py-0.5 text-[10.5px] font-medium ${
                          BADGE_TONE_CLASSES[b.tone || "neutral"]
                        }`}
                      >
                        {b.label}
                      </span>
                    ))}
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
      <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-2.5">
        <div className="min-w-0 flex-1">
          <label className="text-[13px] font-semibold text-foreground">{title}</label>
          <p className="text-[11.5px] text-muted mt-0.5">{helper}</p>
        </div>
        <select
          aria-label={`${title} update mode`}
          value={mode}
          onChange={(e) => onModeChange(e.target.value as "none" | "set")}
          className="h-10 sm:h-9 w-full sm:w-auto sm:min-w-[175px] shrink-0 rounded-md border border-border bg-surface px-2.5 text-xs font-medium text-foreground focus:outline-none focus:border-primary"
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

function buildWorkspaceLevelData({
  levelRecords,
  eligibleAddUsers,
  extraBadgesByUserId,
  ownerMode,
  ownerId,
  makeFallbackUserOption,
  resolveUserName,
}: {
  levelRecords: BulkMemberRecord[];
  eligibleAddUsers: BulkMemberUserOption[];
  extraBadgesByUserId?: Record<string, UserBadge[]>;
  ownerMode: "none" | "set";
  ownerId: string;
  makeFallbackUserOption: (id: string) => BulkMemberUserOption;
  resolveUserName: (id: string) => string;
}) {
  const memberCountByUser = new Map<string, number>();
  const ownerCountByUser = new Map<string, number>();
  const effectiveOwnerCountByUser = new Map<string, number>();
  const ownerIdSet = new Set<string>();
  const allIdSet = new Set<string>();
  const total = levelRecords.length;

  levelRecords.forEach((r) => {
    const uniqueMembers = new Set<string>(r.memberIds);
    if (r.primaryUserId) {
      uniqueMembers.add(r.primaryUserId);
      ownerIdSet.add(r.primaryUserId);
      ownerCountByUser.set(r.primaryUserId, (ownerCountByUser.get(r.primaryUserId) || 0) + 1);
    }
    uniqueMembers.forEach((id) => {
      allIdSet.add(id);
      memberCountByUser.set(id, (memberCountByUser.get(id) || 0) + 1);
    });

    const effectiveOwner = ownerMode === "set" && ownerId ? ownerId : r.primaryUserId;
    if (effectiveOwner) {
      effectiveOwnerCountByUser.set(
        effectiveOwner,
        (effectiveOwnerCountByUser.get(effectiveOwner) || 0) + 1
      );
    }
  });

  const addBadgesByUserId: Record<string, UserBadge[]> = {};
  const removeBadgesByUserId: Record<string, UserBadge[]> = {};
  const ownerTagsByUserId: Record<string, string> = {};
  const lockedRemoveIds = new Set<string>();

  const relevantIds = new Set<string>([
    ...Array.from(allIdSet),
    ...eligibleAddUsers.map((u) => u.id),
  ]);

  relevantIds.forEach((uid) => {
    const mCount = memberCountByUser.get(uid) || 0;
    const oCount = ownerCountByUser.get(uid) || 0;
    const effOwnerCount = effectiveOwnerCountByUser.get(uid) || 0;
    const extra = extraBadgesByUserId?.[uid] || [];
    const badgesForAdd: UserBadge[] = [];
    const badgesForRemove: UserBadge[] = [];

    if (oCount > 0) {
      const label = total > 1 ? `Owner (${oCount}/${total})` : "Owner";
      badgesForAdd.push({ label, tone: "primary" });
      badgesForRemove.push({ label, tone: "primary" });
      ownerTagsByUserId[uid] = total > 1 ? `Current owner (${oCount}/${total})` : "Current owner";
    }
    if (mCount > 0) {
      if (total === 1) {
        if (oCount === 0) {
          badgesForAdd.push({ label: "Already member", tone: "member" });
        }
      } else {
        badgesForAdd.push({ label: `In ${mCount}/${total}`, tone: "member" });
        badgesForRemove.push({ label: `In ${mCount}/${total}`, tone: "neutral" });
      }
    }
    extra.forEach((b) => badgesForAdd.push(b));

    if (total > 0 && effOwnerCount === total) {
      lockedRemoveIds.add(uid);
    }

    if (badgesForAdd.length > 0) addBadgesByUserId[uid] = badgesForAdd;
    if (badgesForRemove.length > 0) removeBadgesByUserId[uid] = badgesForRemove;
  });

  if (ownerMode === "set" && ownerId && total > 0) {
    lockedRemoveIds.add(ownerId);
  }

  const currentMemberUsers = Array.from(allIdSet)
    .map(makeFallbackUserOption)
    .sort((a, b) => a.full_name.localeCompare(b.full_name));

  return {
    currentMemberUsers,
    currentOwnerIds: Array.from(ownerIdSet).sort((a, b) =>
      resolveUserName(a).localeCompare(resolveUserName(b))
    ),
    allMemberIds: currentMemberUsers.map((u) => u.id),
    addBadgesByUserId,
    removeBadgesByUserId,
    ownerTagsByUserId,
    lockedRemoveIds,
  };
}

function buildTaskLevelData({
  levelRecords,
  eligibleUsers,
  scopeBadgeByUserId,
  itemNounPlural,
  primaryMode,
  primaryId,
  makeFallbackUserOption,
  resolveUserName,
}: {
  levelRecords: BulkMemberRecord[];
  eligibleUsers: BulkMemberUserOption[];
  scopeBadgeByUserId: Record<string, string>;
  itemNounPlural: string;
  primaryMode: "none" | "set";
  primaryId: string;
  makeFallbackUserOption: (id: string) => BulkMemberUserOption;
  resolveUserName: (id: string) => string;
}) {
  const total = levelRecords.length;
  const primaryCountByUser = new Map<string, number>();
  const executorCountByUser = new Map<string, number>();
  const watcherCountByUser = new Map<string, number>();
  const primarySet = new Set<string>();
  const execSet = new Set<string>();
  const watcherSet = new Set<string>();

  levelRecords.forEach((r) => {
    if (r.primaryUserId) {
      primarySet.add(r.primaryUserId);
      primaryCountByUser.set(r.primaryUserId, (primaryCountByUser.get(r.primaryUserId) || 0) + 1);
    }
    new Set(r.executorIds).forEach((id) => {
      execSet.add(id);
      executorCountByUser.set(id, (executorCountByUser.get(id) || 0) + 1);
    });
    new Set(r.watcherIds).forEach((id) => {
      watcherSet.add(id);
      watcherCountByUser.set(id, (watcherCountByUser.get(id) || 0) + 1);
    });
  });

  const allRelevantIds = new Set<string>([
    ...eligibleUsers.map((u) => u.id),
    ...Array.from(primarySet),
    ...Array.from(execSet),
    ...Array.from(watcherSet),
  ]);

  const addBadgesByUserId: Record<string, UserBadge[]> = {};
  const removeExecutorBadgesByUserId: Record<string, UserBadge[]> = {};
  const removeWatcherBadgesByUserId: Record<string, UserBadge[]> = {};
  const primaryOptionTags: Record<string, string> = {};
  const lockedExecutorRemoveIds = new Set<string>();

  allRelevantIds.forEach((uid) => {
    const pCount = primaryCountByUser.get(uid) || 0;
    const eCount = executorCountByUser.get(uid) || 0;
    const wCount = watcherCountByUser.get(uid) || 0;
    const scopeTag = scopeBadgeByUserId[uid];

    const list: UserBadge[] = [];
    const optionParts: string[] = [];

    if (pCount > 0) {
      list.push({
        label: total > 1 ? `Primary (${pCount}/${total})` : "Primary assignee",
        tone: "primary",
      });
      optionParts.push(total > 1 ? `Current primary (${pCount}/${total})` : "Current primary");
    }
    if (eCount > 0) {
      list.push({
        label: total > 1 ? `Executor (${eCount}/${total})` : "Executor",
        tone: "executor",
      });
      optionParts.push(total > 1 ? `Executor (${eCount}/${total})` : "Executor");
    }
    if (wCount > 0) {
      list.push({
        label: total > 1 ? `Watcher (${wCount}/${total})` : "Watcher",
        tone: "watcher",
      });
      optionParts.push(total > 1 ? `Watcher (${wCount}/${total})` : "Watcher");
    }

    if (scopeTag) {
      list.push({ label: scopeTag, tone: "neutral" });
      optionParts.push(scopeTag);
    }

    if (list.length > 0) addBadgesByUserId[uid] = list;
    if (optionParts.length > 0) primaryOptionTags[uid] = optionParts.join(", ");

    const execRemoveList = list.filter((b) => b.tone !== "neutral");
    if (execRemoveList.length > 0) removeExecutorBadgesByUserId[uid] = execRemoveList;

    if (wCount > 0) {
      removeWatcherBadgesByUserId[uid] = [
        {
          label: total > 1 ? `Watcher (${wCount}/${total})` : "Watcher",
          tone: "watcher",
        },
      ];
    }

    const replacingPrimaryToDifferent =
      primaryMode === "set" && Boolean(primaryId) && primaryId !== uid;
    if (total > 0 && pCount === total && !replacingPrimaryToDifferent) {
      lockedExecutorRemoveIds.add(uid);
    }
  });

  if (primaryMode === "set" && primaryId) {
    lockedExecutorRemoveIds.add(primaryId);
  }

  const sortIdsByName = (ids: Set<string>) =>
    Array.from(ids).sort((a, b) => resolveUserName(a).localeCompare(resolveUserName(b)));

  return {
    currentExecutorUsers: Array.from(execSet)
      .map(makeFallbackUserOption)
      .sort((a, b) => a.full_name.localeCompare(b.full_name)),
    currentWatcherUsers: Array.from(watcherSet)
      .map(makeFallbackUserOption)
      .sort((a, b) => a.full_name.localeCompare(b.full_name)),
    currentPrimaryIds: sortIdsByName(primarySet),
    currentExecutorIds: sortIdsByName(execSet),
    currentWatcherIds: sortIdsByName(watcherSet),
    primaryOptionTags,
    addBadgesByUserId,
    removeExecutorBadgesByUserId,
    removeWatcherBadgesByUserId,
    lockedExecutorRemoveIds,
    hasPartialEligibility: eligibleUsers.some((u) => Boolean(scopeBadgeByUserId[u.id])),
    itemNounPlural,
  };
}

function WorkspaceLevelSection({
  heading,
  icon: Icon,
  subtitle,
  membersHelper,
  addEmptyMessage,
  ownerHelper,
  ownerEmptyOption,
  eligibleAddUsers,
  scopeData,
  membersMode,
  onMembersModeChange,
  memberIds,
  onMemberIdsChange,
  ownerMode,
  onOwnerModeChange,
  ownerId,
  onOwnerIdChange,
  formatNamesSummary,
}: {
  heading: string;
  icon: React.ElementType;
  subtitle: string;
  membersHelper: string;
  addEmptyMessage: string;
  ownerHelper: string;
  ownerEmptyOption?: string;
  eligibleAddUsers: BulkMemberUserOption[];
  scopeData: ReturnType<typeof buildWorkspaceLevelData>;
  membersMode: MultiUpdateMode;
  onMembersModeChange: (next: MultiUpdateMode) => void;
  memberIds: string[];
  onMemberIdsChange: (next: string[]) => void;
  ownerMode: "none" | "set";
  onOwnerModeChange: (next: "none" | "set") => void;
  ownerId: string;
  onOwnerIdChange: (next: string) => void;
  formatNamesSummary: (ids: string[]) => string;
}) {
  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-1.5">
        <h3 className="text-sm font-semibold text-heading flex items-center gap-1.5">
          <Icon className="h-4 w-4 text-accent-soft-text" aria-hidden />
          {heading}
        </h3>
        <span className="text-[11px] text-muted">{subtitle}</span>
      </div>

      <div className="rounded-lg border border-border bg-surface px-3 py-2 text-xs space-y-1">
        <div className="font-medium text-heading">Currently enrolled</div>
        <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11.5px] text-subtle">
          <span>
            <span className="text-muted">Owner:</span>{" "}
            <span className="font-medium text-foreground">
              {formatNamesSummary(scopeData.currentOwnerIds)}
            </span>
          </span>
          <span>
            <span className="text-muted">Members ({scopeData.allMemberIds.length}):</span>{" "}
            <span className="font-medium text-foreground">
              {formatNamesSummary(scopeData.allMemberIds)}
            </span>
          </span>
        </div>
      </div>

      <UserChecklistRule
        title="Members"
        helper={membersHelper}
        emptyMessage={
          membersMode === "remove"
            ? "No current members on the selected record(s)."
            : addEmptyMessage
        }
        activeNotice={
          membersMode === "remove" && scopeData.lockedRemoveIds.size > 0
            ? "Current Owner cannot be removed unless you set a new owner below."
            : null
        }
        mode={membersMode}
        onModeChange={(next) => {
          const nextMode = next as MultiUpdateMode;
          onMembersModeChange(nextMode);
          if (nextMode === "none") {
            onMemberIdsChange([]);
          } else {
            const pool =
              nextMode === "remove" ? scopeData.currentMemberUsers : eligibleAddUsers;
            const allowed = new Set(pool.map((u) => u.id));
            onMemberIdsChange(
              memberIds.filter(
                (id) => allowed.has(id) && !(nextMode === "remove" && scopeData.lockedRemoveIds.has(id))
              )
            );
          }
        }}
        modeOptions={MULTI_MODE_OPTIONS}
        selectedUserIds={memberIds}
        onSelectedUserIdsChange={onMemberIdsChange}
        users={membersMode === "remove" ? scopeData.currentMemberUsers : eligibleAddUsers}
        badgesByUserId={
          membersMode === "remove" ? scopeData.removeBadgesByUserId : scopeData.addBadgesByUserId
        }
        disabledUserIds={membersMode === "remove" ? scopeData.lockedRemoveIds : undefined}
      />

      <SingleUserRule
        title="Owner"
        helper={ownerHelper}
        emptyOptionLabel={ownerEmptyOption}
        keepLabel="Keep current owner"
        setLabel="Set new owner"
        placeholder="Select owner…"
        mode={ownerMode}
        onModeChange={(next) => {
          onOwnerModeChange(next);
          if (next === "none") {
            onOwnerIdChange("");
          } else if (next === "set" && ownerId && !eligibleAddUsers.some((u) => u.id === ownerId)) {
            onOwnerIdChange("");
          }
        }}
        selectedUserId={ownerId}
        onSelectedUserIdChange={(nextOwner) => {
          onOwnerIdChange(nextOwner);
          if (nextOwner && membersMode === "remove") {
            onMemberIdsChange(memberIds.filter((id) => id !== nextOwner));
          }
        }}
        users={eligibleAddUsers}
        badgeTextByUserId={scopeData.ownerTagsByUserId}
      />
    </section>
  );
}

function TaskLevelSection({
  heading,
  icon: Icon,
  subtitle,
  multiScopeNotice,
  scopeLabel,
  emptyPoolMessage,
  emptyOptionLabel,
  eligibleUsers,
  scopeData,
  primaryMode,
  onPrimaryModeChange,
  primaryId,
  onPrimaryIdChange,
  executorsMode,
  onExecutorsModeChange,
  executorIds,
  onExecutorIdsChange,
  watchersMode,
  onWatchersModeChange,
  watcherIds,
  onWatcherIdsChange,
  formatNamesSummary,
}: {
  heading: string;
  icon: React.ElementType;
  subtitle: string;
  multiScopeNotice?: React.ReactNode;
  scopeLabel: string;
  emptyPoolMessage: string;
  emptyOptionLabel: string;
  eligibleUsers: BulkMemberUserOption[];
  scopeData: ReturnType<typeof buildTaskLevelData>;
  primaryMode: "none" | "set";
  onPrimaryModeChange: (next: "none" | "set") => void;
  primaryId: string;
  onPrimaryIdChange: (next: string) => void;
  executorsMode: MultiUpdateMode;
  onExecutorsModeChange: (next: MultiUpdateMode) => void;
  executorIds: string[];
  onExecutorIdsChange: (next: string[]) => void;
  watchersMode: MultiUpdateMode;
  onWatchersModeChange: (next: MultiUpdateMode) => void;
  watcherIds: string[];
  onWatcherIdsChange: (next: string[]) => void;
  formatNamesSummary: (ids: string[]) => string;
}) {
  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-1.5">
        <h3 className="text-sm font-semibold text-heading flex items-center gap-1.5">
          <Icon className="h-4 w-4 text-accent-soft-text" aria-hidden />
          {heading}
        </h3>
        <span className="text-[11px] text-muted">{subtitle}</span>
      </div>

      <div className="rounded-lg border border-border bg-surface px-3 py-2 text-xs space-y-1">
        <div className="font-medium text-heading">Currently assigned</div>
        <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11.5px] text-subtle">
          <span>
            <span className="text-muted">Primary assignee:</span>{" "}
            <span className="font-medium text-foreground">
              {formatNamesSummary(scopeData.currentPrimaryIds)}
            </span>
          </span>
          <span>
            <span className="text-muted">
              Executors ({scopeData.currentExecutorIds.length}):
            </span>{" "}
            <span className="font-medium text-foreground">
              {formatNamesSummary(scopeData.currentExecutorIds)}
            </span>
          </span>
          <span>
            <span className="text-muted">
              Watchers ({scopeData.currentWatcherIds.length}):
            </span>{" "}
            <span className="font-medium text-foreground">
              {formatNamesSummary(scopeData.currentWatcherIds)}
            </span>
          </span>
        </div>
      </div>

      {scopeData.hasPartialEligibility && multiScopeNotice && (
        <div className="rounded-lg border border-info-border bg-info-soft/40 px-3 py-2 text-[11.5px] text-foreground">
          {multiScopeNotice}
        </div>
      )}

      <SingleUserRule
        title="Primary assignee"
        helper={`Only members of ${scopeLabel} can be assigned.`}
        emptyOptionLabel={emptyOptionLabel}
        keepLabel="Keep current primary"
        setLabel="Set primary assignee"
        placeholder="Select primary assignee…"
        mode={primaryMode}
        onModeChange={(next) => {
          onPrimaryModeChange(next);
          if (next === "none") {
            onPrimaryIdChange("");
          } else if (next === "set" && primaryId && !eligibleUsers.some((u) => u.id === primaryId)) {
            onPrimaryIdChange("");
          }
        }}
        selectedUserId={primaryId}
        onSelectedUserIdChange={(nextPrimary) => {
          onPrimaryIdChange(nextPrimary);
          if (nextPrimary && executorsMode === "remove") {
            onExecutorIdsChange(executorIds.filter((id) => id !== nextPrimary));
          }
        }}
        users={eligibleUsers}
        badgeTextByUserId={scopeData.primaryOptionTags}
      />

      <UserChecklistRule
        title="Executors"
        helper={`Add from ${scopeLabel} or remove current executors.`}
        emptyMessage={
          executorsMode === "remove"
            ? "No executors are currently assigned on the selected item(s)."
            : emptyPoolMessage
        }
        activeNotice={
          executorsMode === "remove" && scopeData.lockedExecutorRemoveIds.size > 0
            ? "Primary assignee stays an executor unless you select a different Primary assignee above."
            : null
        }
        mode={executorsMode}
        onModeChange={(next) => {
          const nextMode = next as MultiUpdateMode;
          onExecutorsModeChange(nextMode);
          if (nextMode === "none") {
            onExecutorIdsChange([]);
          } else {
            const pool =
              nextMode === "remove" ? scopeData.currentExecutorUsers : eligibleUsers;
            const allowed = new Set(pool.map((u) => u.id));
            onExecutorIdsChange(
              executorIds.filter(
                (id) =>
                  allowed.has(id) &&
                  !(nextMode === "remove" && scopeData.lockedExecutorRemoveIds.has(id))
              )
            );
          }
        }}
        modeOptions={MULTI_MODE_OPTIONS}
        selectedUserIds={executorIds}
        onSelectedUserIdsChange={onExecutorIdsChange}
        users={executorsMode === "remove" ? scopeData.currentExecutorUsers : eligibleUsers}
        badgesByUserId={
          executorsMode === "remove"
            ? scopeData.removeExecutorBadgesByUserId
            : scopeData.addBadgesByUserId
        }
        disabledUserIds={
          executorsMode === "remove" ? scopeData.lockedExecutorRemoveIds : undefined
        }
      />

      <UserChecklistRule
        title="Watchers"
        helper={`Add from ${scopeLabel} or remove current watchers.`}
        emptyMessage={
          watchersMode === "remove"
            ? "No watchers are currently assigned on the selected item(s)."
            : emptyPoolMessage
        }
        mode={watchersMode}
        onModeChange={(next) => {
          const nextMode = next as MultiUpdateMode;
          onWatchersModeChange(nextMode);
          if (nextMode === "none") {
            onWatcherIdsChange([]);
          } else {
            const pool =
              nextMode === "remove" ? scopeData.currentWatcherUsers : eligibleUsers;
            const allowed = new Set(pool.map((u) => u.id));
            onWatcherIdsChange(watcherIds.filter((id) => allowed.has(id)));
          }
        }}
        modeOptions={MULTI_MODE_OPTIONS}
        selectedUserIds={watcherIds}
        onSelectedUserIdsChange={onWatcherIdsChange}
        users={watchersMode === "remove" ? scopeData.currentWatcherUsers : eligibleUsers}
        badgesByUserId={
          watchersMode === "remove"
            ? scopeData.removeWatcherBadgesByUserId
            : scopeData.addBadgesByUserId
        }
      />
    </section>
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
    parentTaskMemberUserIdsByTaskId?: Record<string, string[]>;
    userNamesById?: Record<string, string>;
  };
}) {
  const [records, setRecords] = useState<BulkMemberRecord[]>(initialData.records || []);
  const [users, setUsers] = useState<BulkMemberUserOption[]>(initialData.users || []);
  const [workspaces, setWorkspaces] = useState(initialData.workspaces || []);
  const [directMemberUserIdsByWs, setDirectMemberUserIdsByWs] = useState<
    Record<string, string[]>
  >(initialData.directMemberUserIdsByWs || {});
  const [parentTaskMemberUserIdsByTaskId, setParentTaskMemberUserIdsByTaskId] = useState<
    Record<string, string[]>
  >(initialData.parentTaskMemberUserIdsByTaskId || {});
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

  // Root Workspace change state (adds from All employees)
  const [wsMembersMode, setWsMembersMode] = useState<MultiUpdateMode>("none");
  const [wsMemberIds, setWsMemberIds] = useState<string[]>([]);
  const [wsOwnerMode, setWsOwnerMode] = useState<"none" | "set">("none");
  const [wsOwnerId, setWsOwnerId] = useState("");

  // Sub-workspace change state (adds strictly from parent Workspace members)
  const [subWsMembersMode, setSubWsMembersMode] = useState<MultiUpdateMode>("none");
  const [subWsMemberIds, setSubWsMemberIds] = useState<string[]>([]);
  const [subWsOwnerMode, setSubWsOwnerMode] = useState<"none" | "set">("none");
  const [subWsOwnerId, setSubWsOwnerId] = useState("");

  // Task change state (adds strictly from immediate Workspace / Sub-workspace members)
  const [taskPrimaryMode, setTaskPrimaryMode] = useState<"none" | "set">("none");
  const [taskPrimaryId, setTaskPrimaryId] = useState("");
  const [taskExecutorsMode, setTaskExecutorsMode] = useState<MultiUpdateMode>("none");
  const [taskExecutorIds, setTaskExecutorIds] = useState<string[]>([]);
  const [taskWatchersMode, setTaskWatchersMode] = useState<MultiUpdateMode>("none");
  const [taskWatcherIds, setTaskWatcherIds] = useState<string[]>([]);

  // Sub-task change state (adds strictly from parent Task members)
  const [subTaskPrimaryMode, setSubTaskPrimaryMode] = useState<"none" | "set">("none");
  const [subTaskPrimaryId, setSubTaskPrimaryId] = useState("");
  const [subTaskExecutorsMode, setSubTaskExecutorsMode] = useState<MultiUpdateMode>("none");
  const [subTaskExecutorIds, setSubTaskExecutorIds] = useState<string[]>([]);
  const [subTaskWatchersMode, setSubTaskWatchersMode] = useState<MultiUpdateMode>("none");
  const [subTaskWatcherIds, setSubTaskWatcherIds] = useState<string[]>([]);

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

  const selectedRootWsRecords = useMemo(
    () => selectedRecords.filter((r) => r.entityType === "WORKSPACE"),
    [selectedRecords]
  );

  const selectedSubWsRecords = useMemo(
    () => selectedRecords.filter((r) => r.entityType === "SUB_WORKSPACE"),
    [selectedRecords]
  );

  const selectedMainTaskRecords = useMemo(
    () => selectedRecords.filter((r) => r.entityType === "TASK"),
    [selectedRecords]
  );

  const selectedSubTaskRecords = useMemo(
    () => selectedRecords.filter((r) => r.entityType === "SUB_TASK"),
    [selectedRecords]
  );

  const hasRootWsTarget = selectedRootWsRecords.length > 0;
  const hasSubWsTarget = selectedSubWsRecords.length > 0;
  const hasMainTaskTarget = selectedMainTaskRecords.length > 0;
  const hasSubTaskTarget = selectedSubTaskRecords.length > 0;

  const resolveUserName = (id: string) =>
    userById.get(id)?.full_name || userNamesById[id] || "User";

  const makeFallbackUserOption = (id: string): BulkMemberUserOption =>
    userById.get(id) || {
      id,
      full_name: userNamesById[id] || "Assigned user",
      email: "",
    };

  // Level 1: Root Workspaces (eligible pool = All active employees)
  const rootWsScopeData = useMemo(
    () =>
      buildWorkspaceLevelData({
        levelRecords: selectedRootWsRecords,
        eligibleAddUsers: users,
        ownerMode: wsOwnerMode,
        ownerId: wsOwnerId,
        makeFallbackUserOption,
        resolveUserName,
      }),
    [selectedRootWsRecords, users, wsOwnerMode, wsOwnerId, userById, userNamesById]
  );

  // Level 2: Sub-workspaces (eligible pool = Parent Workspace members only)
  const { subWsEligibleUsers, subWsScopeData } = useMemo(() => {
    const total = selectedSubWsRecords.length;
    const distinctParents = new Set(
      selectedSubWsRecords.map((r) => r.parentId).filter(Boolean)
    );
    const countByUser = new Map<string, number>();
    selectedSubWsRecords.forEach((r) => {
      const parentIds = r.parentId ? directMemberUserIdsByWs[r.parentId] || [] : [];
      new Set(parentIds).forEach((uid) => {
        countByUser.set(uid, (countByUser.get(uid) || 0) + 1);
      });
    });

    const eligibleUsers = users
      .filter((u) => countByUser.has(u.id))
      .sort((a, b) => {
        const diff = (countByUser.get(b.id) || 0) - (countByUser.get(a.id) || 0);
        return diff !== 0 ? diff : a.full_name.localeCompare(b.full_name);
      });

    const extraBadges: Record<string, UserBadge[]> = {};
    if (distinctParents.size > 1) {
      for (const u of eligibleUsers) {
        const cnt = countByUser.get(u.id) || 0;
        if (cnt < total) {
          extraBadges[u.id] = [{ label: `${cnt}/${total} parents`, tone: "neutral" }];
        }
      }
    }

    return {
      subWsEligibleUsers: eligibleUsers,
      subWsScopeData: buildWorkspaceLevelData({
        levelRecords: selectedSubWsRecords,
        eligibleAddUsers: eligibleUsers,
        extraBadgesByUserId: extraBadges,
        ownerMode: subWsOwnerMode,
        ownerId: subWsOwnerId,
        makeFallbackUserOption,
        resolveUserName,
      }),
    };
  }, [
    selectedSubWsRecords,
    users,
    directMemberUserIdsByWs,
    subWsOwnerMode,
    subWsOwnerId,
    userById,
    userNamesById,
  ]);

  // Level 3: Tasks (eligible pool = Immediate Workspace or Sub-workspace members only)
  const { mainTaskEligibleUsers, mainTaskScopeData } = useMemo(() => {
    const total = selectedMainTaskRecords.length;
    const distinctWsIds = new Set(
      selectedMainTaskRecords.map((r) => r.workspaceId).filter(Boolean)
    );
    const countByUser = new Map<string, number>();

    selectedMainTaskRecords.forEach((r) => {
      const directIds = r.workspaceId ? directMemberUserIdsByWs[r.workspaceId] || [] : [];
      new Set(directIds).forEach((uid) => {
        countByUser.set(uid, (countByUser.get(uid) || 0) + 1);
      });
    });

    const eligibleUsers = users
      .filter((u) => countByUser.has(u.id))
      .sort((a, b) => {
        const diff = (countByUser.get(b.id) || 0) - (countByUser.get(a.id) || 0);
        return diff !== 0 ? diff : a.full_name.localeCompare(b.full_name);
      });

    const scopeBadgeByUserId: Record<string, string> = {};
    if (distinctWsIds.size > 1) {
      for (const u of eligibleUsers) {
        const cnt = countByUser.get(u.id) || 0;
        if (cnt < total) scopeBadgeByUserId[u.id] = `${cnt}/${total} tasks`;
      }
    }

    return {
      mainTaskEligibleUsers: eligibleUsers,
      mainTaskScopeData: buildTaskLevelData({
        levelRecords: selectedMainTaskRecords,
        eligibleUsers,
        scopeBadgeByUserId,
        itemNounPlural: "tasks",
        primaryMode: taskPrimaryMode,
        primaryId: taskPrimaryId,
        makeFallbackUserOption,
        resolveUserName,
      }),
    };
  }, [
    selectedMainTaskRecords,
    users,
    directMemberUserIdsByWs,
    taskPrimaryMode,
    taskPrimaryId,
    userById,
    userNamesById,
  ]);

  // Level 4: Sub-tasks (eligible pool = Parent Task members only)
  const { subTaskEligibleUsers, subTaskScopeData } = useMemo(() => {
    const total = selectedSubTaskRecords.length;
    const distinctParentTasks = new Set(
      selectedSubTaskRecords.map((r) => r.parentId).filter(Boolean)
    );
    const countByUser = new Map<string, number>();

    selectedSubTaskRecords.forEach((r) => {
      const parentTaskMembers = r.parentId
        ? parentTaskMemberUserIdsByTaskId[r.parentId] || []
        : [];
      new Set(parentTaskMembers).forEach((uid) => {
        countByUser.set(uid, (countByUser.get(uid) || 0) + 1);
      });
    });

    const eligibleUsers = users
      .filter((u) => countByUser.has(u.id))
      .sort((a, b) => {
        const diff = (countByUser.get(b.id) || 0) - (countByUser.get(a.id) || 0);
        return diff !== 0 ? diff : a.full_name.localeCompare(b.full_name);
      });

    const scopeBadgeByUserId: Record<string, string> = {};
    if (distinctParentTasks.size > 1) {
      for (const u of eligibleUsers) {
        const cnt = countByUser.get(u.id) || 0;
        if (cnt < total) scopeBadgeByUserId[u.id] = `${cnt}/${total} sub-tasks`;
      }
    }

    return {
      subTaskEligibleUsers: eligibleUsers,
      subTaskScopeData: buildTaskLevelData({
        levelRecords: selectedSubTaskRecords,
        eligibleUsers,
        scopeBadgeByUserId,
        itemNounPlural: "sub-tasks",
        primaryMode: subTaskPrimaryMode,
        primaryId: subTaskPrimaryId,
        makeFallbackUserOption,
        resolveUserName,
      }),
    };
  }, [
    selectedSubTaskRecords,
    users,
    parentTaskMemberUserIdsByTaskId,
    subTaskPrimaryMode,
    subTaskPrimaryId,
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
    setWsOwnerMode("none");
    setWsOwnerId("");
    setSubWsMembersMode("none");
    setSubWsMemberIds([]);
    setSubWsOwnerMode("none");
    setSubWsOwnerId("");
    setTaskPrimaryMode("none");
    setTaskPrimaryId("");
    setTaskExecutorsMode("none");
    setTaskExecutorIds([]);
    setTaskWatchersMode("none");
    setTaskWatcherIds([]);
    setSubTaskPrimaryMode("none");
    setSubTaskPrimaryId("");
    setSubTaskExecutorsMode("none");
    setSubTaskExecutorIds([]);
    setSubTaskWatchersMode("none");
    setSubTaskWatcherIds([]);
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
      setDirectMemberUserIdsByWs(fresh.directMemberUserIdsByWs || {});
      setParentTaskMemberUserIdsByTaskId(fresh.parentTaskMemberUserIdsByTaskId || {});
      setUserNamesById(fresh.userNamesById || {});
      const validIds = new Set(fresh.records.map((r) => r.id));
      setSelectedIds((prev) => new Set(Array.from(prev).filter((id) => validIds.has(id))));
    } catch (err: any) {
      toast.error(err?.message || "Failed to refresh records");
    } finally {
      setLoading(false);
    }
  };

  const hasMultiEffect = (mode: MultiUpdateMode, ids: string[]) =>
    (mode === "add" || mode === "remove") && ids.length > 0;

  const hasWsChangesPending =
    hasRootWsTarget &&
    (hasMultiEffect(wsMembersMode, wsMemberIds) || (wsOwnerMode === "set" && Boolean(wsOwnerId)));
  const hasSubWsChangesPending =
    hasSubWsTarget &&
    (hasMultiEffect(subWsMembersMode, subWsMemberIds) ||
      (subWsOwnerMode === "set" && Boolean(subWsOwnerId)));
  const hasMainTaskChangesPending =
    hasMainTaskTarget &&
    ((taskPrimaryMode === "set" && Boolean(taskPrimaryId)) ||
      hasMultiEffect(taskExecutorsMode, taskExecutorIds) ||
      hasMultiEffect(taskWatchersMode, taskWatcherIds));
  const hasSubTaskChangesPending =
    hasSubTaskTarget &&
    ((subTaskPrimaryMode === "set" && Boolean(subTaskPrimaryId)) ||
      hasMultiEffect(subTaskExecutorsMode, subTaskExecutorIds) ||
      hasMultiEffect(subTaskWatchersMode, subTaskWatcherIds));

  const hasAnyPendingChange =
    hasWsChangesPending ||
    hasSubWsChangesPending ||
    hasMainTaskChangesPending ||
    hasSubTaskChangesPending;

  const handleApplyUpdate = async () => {
    if (selectedRecords.length === 0 || !hasAnyPendingChange) return;

    setSubmitting(true);
    try {
      const res = await bulkUpdateMembersAction({
        targets: selectedRecords.map((r) => ({ id: r.id, entityType: r.entityType })),
        workspaceChanges: hasWsChangesPending
          ? {
              membersMode: wsMembersMode,
              memberIds: wsMemberIds,
              ownerMode: wsOwnerMode,
              ownerId: wsOwnerId || undefined,
            }
          : undefined,
        subWorkspaceChanges: hasSubWsChangesPending
          ? {
              membersMode: subWsMembersMode,
              memberIds: subWsMemberIds,
              ownerMode: subWsOwnerMode,
              ownerId: subWsOwnerId || undefined,
            }
          : undefined,
        taskChanges: hasMainTaskChangesPending
          ? {
              primaryMode: taskPrimaryMode,
              primaryAssigneeId: taskPrimaryId || undefined,
              executorsMode: taskExecutorsMode,
              executorIds: taskExecutorIds,
              watchersMode: taskWatchersMode,
              watcherIds: taskWatcherIds,
            }
          : undefined,
        subTaskChanges: hasSubTaskChangesPending
          ? {
              primaryMode: subTaskPrimaryMode,
              primaryAssigneeId: subTaskPrimaryId || undefined,
              executorsMode: subTaskExecutorsMode,
              executorIds: subTaskExecutorIds,
              watchersMode: subTaskWatchersMode,
              watcherIds: subTaskWatcherIds,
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
        description="Select Workspaces, Sub-workspaces, Tasks, or Sub-tasks to update Members, Owners, Primary assignees, Executors, or Watchers in bulk."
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
                      <span className="text-muted">{isWs ? "Owner:" : "Primary assignee:"}</span>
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
                          <span className="text-muted">Executors ({r.executorIds.length}):</span>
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
                    <AppTableHead>Record & type</AppTableHead>
                    <AppTableHead>Hierarchy / Parent</AppTableHead>
                    <AppTableHead>Owner / Primary assignee</AppTableHead>
                    <AppTableHead>Members / Executors / Watchers</AppTableHead>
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
                              {isWs ? "Owner" : "Primary assignee"}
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
                            </div>
                          ) : (
                            <div className="space-y-1">
                              <div className="flex flex-wrap items-center gap-1">
                                <span className="font-medium text-muted">
                                  Executors ({r.executorIds.length}):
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
              {hasRootWsTarget && (
                <WorkspaceLevelSection
                  heading={`Workspaces (${selectedBreakdown.WORKSPACE})`}
                  icon={Folder}
                  subtitle="All employees · Removals cascade to Sub-workspaces & Tasks"
                  membersHelper="Add from all employees or remove current members across selected Workspaces."
                  addEmptyMessage="No active employees available."
                  ownerHelper="Transfer ownership across selected Workspaces."
                  eligibleAddUsers={users}
                  scopeData={rootWsScopeData}
                  membersMode={wsMembersMode}
                  onMembersModeChange={setWsMembersMode}
                  memberIds={wsMemberIds}
                  onMemberIdsChange={setWsMemberIds}
                  ownerMode={wsOwnerMode}
                  onOwnerModeChange={setWsOwnerMode}
                  ownerId={wsOwnerId}
                  onOwnerIdChange={setWsOwnerId}
                  formatNamesSummary={formatNamesSummary}
                />
              )}

              {hasSubWsTarget && (
                <WorkspaceLevelSection
                  heading={`Sub-workspaces (${selectedBreakdown.SUB_WORKSPACE})`}
                  icon={FolderTree}
                  subtitle={`Scoped to parent Workspace members (${subWsEligibleUsers.length} eligible) · Removals cascade to child Tasks`}
                  membersHelper="Add strictly from the parent Workspace members or remove current Sub-workspace members."
                  addEmptyMessage="No eligible members in the parent Workspace. Add members to the parent Workspace first."
                  ownerHelper="Only members of the parent Workspace can own this Sub-workspace."
                  ownerEmptyOption="No members in the parent Workspace"
                  eligibleAddUsers={subWsEligibleUsers}
                  scopeData={subWsScopeData}
                  membersMode={subWsMembersMode}
                  onMembersModeChange={setSubWsMembersMode}
                  memberIds={subWsMemberIds}
                  onMemberIdsChange={setSubWsMemberIds}
                  ownerMode={subWsOwnerMode}
                  onOwnerModeChange={setSubWsOwnerMode}
                  ownerId={subWsOwnerId}
                  onOwnerIdChange={setSubWsOwnerId}
                  formatNamesSummary={formatNamesSummary}
                />
              )}

              {hasMainTaskTarget && (
                <TaskLevelSection
                  heading={`Tasks (${selectedBreakdown.TASK})`}
                  icon={UserCheck}
                  subtitle={`Scoped to immediate Workspace / Sub-workspace members (${mainTaskEligibleUsers.length} eligible) · Removals check Sub-tasks`}
                  multiScopeNotice={
                    <>
                      Selected tasks belong to different Workspaces / Sub-workspaces. Users marked{" "}
                      <span className="font-semibold">k/n tasks</span> only update tasks where they
                      are direct Workspace / Sub-workspace members.
                    </>
                  }
                  scopeLabel="the selected tasks' Workspace / Sub-workspace"
                  emptyPoolMessage="No eligible members in the selected tasks' Workspace / Sub-workspace."
                  emptyOptionLabel="No members in selected tasks' Workspace / Sub-workspace"
                  eligibleUsers={mainTaskEligibleUsers}
                  scopeData={mainTaskScopeData}
                  primaryMode={taskPrimaryMode}
                  onPrimaryModeChange={setTaskPrimaryMode}
                  primaryId={taskPrimaryId}
                  onPrimaryIdChange={setTaskPrimaryId}
                  executorsMode={taskExecutorsMode}
                  onExecutorsModeChange={setTaskExecutorsMode}
                  executorIds={taskExecutorIds}
                  onExecutorIdsChange={setTaskExecutorIds}
                  watchersMode={taskWatchersMode}
                  onWatchersModeChange={setTaskWatchersMode}
                  watcherIds={taskWatcherIds}
                  onWatcherIdsChange={setTaskWatcherIds}
                  formatNamesSummary={formatNamesSummary}
                />
              )}

              {hasSubTaskTarget && (
                <TaskLevelSection
                  heading={`Sub-tasks (${selectedBreakdown.SUB_TASK})`}
                  icon={CornerDownRight}
                  subtitle={`Scoped to parent Task members (${subTaskEligibleUsers.length} eligible)`}
                  multiScopeNotice="Selected sub-tasks belong to different parent Tasks. Users marked k/n sub-tasks only update sub-tasks where they belong to the parent Task."
                  scopeLabel="the parent Task (Primary assignee, Executors, Watchers)"
                  emptyPoolMessage="No members assigned on the parent Task. Assign members to the parent Task first."
                  emptyOptionLabel="No members assigned on the parent Task"
                  eligibleUsers={subTaskEligibleUsers}
                  scopeData={subTaskScopeData}
                  primaryMode={subTaskPrimaryMode}
                  onPrimaryModeChange={setSubTaskPrimaryMode}
                  primaryId={subTaskPrimaryId}
                  onPrimaryIdChange={setSubTaskPrimaryId}
                  executorsMode={subTaskExecutorsMode}
                  onExecutorsModeChange={setSubTaskExecutorsMode}
                  executorIds={subTaskExecutorIds}
                  onExecutorIdsChange={setSubTaskExecutorIds}
                  watchersMode={subTaskWatchersMode}
                  onWatchersModeChange={setSubTaskWatchersMode}
                  watcherIds={subTaskWatcherIds}
                  onWatcherIdsChange={setSubTaskWatcherIds}
                  formatNamesSummary={formatNamesSummary}
                />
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
