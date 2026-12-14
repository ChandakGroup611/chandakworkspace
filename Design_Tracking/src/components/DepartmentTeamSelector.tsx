"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import { AlertCircle, ChevronDown, Search, Users, X } from "lucide-react";

export interface TeamCandidateItem {
  id: string;
  fullName: string;
  email?: string;
  designDepartmentId?: string | null;
  designDepartmentName?: string | null;
  coreDepartmentName?: string | null;
  displayDepartmentName?: string | null;
}

export interface DepartmentItem {
  id: string;
  code?: string;
  name: string;
}

interface DeptOption {
  id: string;
  name: string;
  isDesignDept: boolean;
  userCount: number;
}

interface DepartmentTeamSelectorProps {
  departments: DepartmentItem[];
  teamCandidates: TeamCandidateItem[];
  selectedSendingDeptIds: string[];
  onChangeSendingDeptIds: (ids: string[]) => void;
  selectedReceivingDeptIds: string[];
  onChangeReceivingDeptIds: (ids: string[]) => void;
  senderTeamIds: string[];
  onChangeSenderTeamIds: (ids: string[]) => void;
  receiverTeamIds: string[];
  onChangeReceiverTeamIds: (ids: string[]) => void;
  transferScopeNote?: string;
  onChangeTransferScopeNote?: (val: string) => void;
  showScopeNote?: boolean;
}

/** Resolves a stable department key for grouping and filtering candidates. */
export function resolveCandidateDeptKey(u: TeamCandidateItem): string {
  if (u.designDepartmentId) return u.designDepartmentId;
  const core = String(u.coreDepartmentName || "").trim();
  if (core) return `__core__:${core}`;
  return "__unassigned__";
}

/** Formats every user row as "Username – Department". */
export function formatCandidateWithDepartment(u: TeamCandidateItem): string {
  const dept =
    String(u.displayDepartmentName || "").trim() ||
    String(u.designDepartmentName || "").trim() ||
    String(u.coreDepartmentName || "").trim() ||
    "Unassigned";
  return `${u.fullName} – ${dept}`;
}

export const DepartmentTeamSelector: React.FC<DepartmentTeamSelectorProps> = ({
  departments,
  teamCandidates,
  selectedSendingDeptIds,
  onChangeSendingDeptIds,
  selectedReceivingDeptIds,
  onChangeReceivingDeptIds,
  senderTeamIds,
  onChangeSenderTeamIds,
  receiverTeamIds,
  onChangeReceiverTeamIds,
  transferScopeNote = "",
  onChangeTransferScopeNote,
  showScopeNote = true,
}) => {
  const [openMenu, setOpenMenu] = useState<"NONE" | "SENDER" | "RECEIVER">("NONE");
  const [senderSearch, setSenderSearch] = useState("");
  const [receiverSearch, setReceiverSearch] = useState("");
  const sendMenuRef = useRef<HTMLDivElement>(null);
  const recvMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        sendMenuRef.current &&
        !sendMenuRef.current.contains(target) &&
        recvMenuRef.current &&
        !recvMenuRef.current.contains(target)
      ) {
        setOpenMenu("NONE");
      }
    };
    document.addEventListener("mousedown", onDocClick);
    return () => document.removeEventListener("mousedown", onDocClick);
  }, []);

  const deptOptions = useMemo<DeptOption[]>(() => {
    const countByKey = new Map<string, number>();
    for (const u of teamCandidates) {
      const k = resolveCandidateDeptKey(u);
      countByKey.set(k, (countByKey.get(k) || 0) + 1);
    }

    const opts: DeptOption[] = departments.map((d) => ({
      id: d.id,
      name: d.name,
      isDesignDept: true,
      userCount: countByKey.get(d.id) || 0,
    }));

    const seenSynthetic = new Set<string>();
    for (const u of teamCandidates) {
      if (u.designDepartmentId) continue;
      const key = resolveCandidateDeptKey(u);
      if (seenSynthetic.has(key)) continue;
      seenSynthetic.add(key);
      const label = key === "__unassigned__" ? "Unassigned" : String(u.coreDepartmentName || "").trim();
      opts.push({
        id: key,
        name: label,
        isDesignDept: false,
        userCount: countByKey.get(key) || 0,
      });
    }
    return opts;
  }, [departments, teamCandidates]);

  const deptNameById = useMemo(() => new Map(deptOptions.map((d) => [d.id, d.name])), [deptOptions]);

  const applyDeptChange = (panel: "SENDER" | "RECEIVER", nextDepts: string[]) => {
    const nextDeptSet = new Set(nextDepts);
    if (panel === "SENDER") {
      onChangeSendingDeptIds(nextDepts);
      const allowedSenderIds = senderTeamIds.filter((uid) => {
        const u = teamCandidates.find((c) => c.id === uid);
        return u && nextDeptSet.has(resolveCandidateDeptKey(u));
      });
      if (allowedSenderIds.length !== senderTeamIds.length) {
        onChangeSenderTeamIds(allowedSenderIds);
      }
    } else {
      onChangeReceivingDeptIds(nextDepts);
      const senderSet = new Set(senderTeamIds);
      const allowedReceiverIds = receiverTeamIds.filter((uid) => {
        const u = teamCandidates.find((c) => c.id === uid);
        return u && nextDeptSet.has(resolveCandidateDeptKey(u)) && !senderSet.has(uid);
      });
      if (allowedReceiverIds.length !== receiverTeamIds.length) {
        onChangeReceiverTeamIds(allowedReceiverIds);
      }
    }
  };

  const toggleDept = (panel: "SENDER" | "RECEIVER", deptId: string) => {
    const current = panel === "SENDER" ? selectedSendingDeptIds : selectedReceivingDeptIds;
    const next = current.includes(deptId) ? current.filter((x) => x !== deptId) : [...current, deptId];
    applyDeptChange(panel, next);
  };

  const overlapDepts = useMemo(() => {
    const recvSet = new Set(selectedReceivingDeptIds);
    return selectedSendingDeptIds
      .filter((id) => recvSet.has(id))
      .map((id) => deptNameById.get(id) || id);
  }, [selectedSendingDeptIds, selectedReceivingDeptIds, deptNameById]);

  const senderSet = useMemo(() => new Set(senderTeamIds), [senderTeamIds]);
  const receiverSet = useMemo(() => new Set(receiverTeamIds), [receiverTeamIds]);
  const selectedSendingDeptSet = useMemo(() => new Set(selectedSendingDeptIds), [selectedSendingDeptIds]);
  const selectedReceivingDeptSet = useMemo(() => new Set(selectedReceivingDeptIds), [selectedReceivingDeptIds]);

  const senderCandidates = useMemo(() => {
    if (selectedSendingDeptIds.length === 0) return [];
    const q = senderSearch.trim().toLowerCase();
    return teamCandidates
      .filter((u) => selectedSendingDeptSet.has(resolveCandidateDeptKey(u)))
      .filter((u) => !q || formatCandidateWithDepartment(u).toLowerCase().includes(q));
  }, [teamCandidates, selectedSendingDeptIds.length, selectedSendingDeptSet, senderSearch]);

  const receiverCandidates = useMemo(() => {
    if (selectedReceivingDeptIds.length === 0) return [];
    const q = receiverSearch.trim().toLowerCase();
    return teamCandidates
      .filter((u) => selectedReceivingDeptSet.has(resolveCandidateDeptKey(u)))
      .filter((u) => !q || formatCandidateWithDepartment(u).toLowerCase().includes(q));
  }, [teamCandidates, selectedReceivingDeptIds.length, selectedReceivingDeptSet, receiverSearch]);

  const renderDeptDropdown = (panel: "SENDER" | "RECEIVER") => {
    const selectedIds = panel === "SENDER" ? selectedSendingDeptIds : selectedReceivingDeptIds;
    const isOpen = openMenu === panel;
    const refObj = panel === "SENDER" ? sendMenuRef : recvMenuRef;
    const placeholder = panel === "SENDER" ? "Select sending departments…" : "Select receiving departments…";

    return (
      <div className="space-y-1.5" ref={refObj}>
        <div className="relative">
          <button
            type="button"
            onClick={() => setOpenMenu(isOpen ? "NONE" : panel)}
            className="w-full min-h-10 rounded-lg border border-border bg-surface px-2.5 py-2 text-xs text-left flex items-center justify-between gap-2 hover:border-primary/60 cursor-pointer"
          >
            <span className={selectedIds.length === 0 ? "text-muted-foreground" : "font-medium text-foreground truncate"}>
              {selectedIds.length === 0
                ? placeholder
                : `${selectedIds.length} department${selectedIds.length === 1 ? "" : "s"} selected`}
            </span>
            <ChevronDown className={`h-3.5 w-3.5 text-muted-foreground shrink-0 transition-transform ${isOpen ? "rotate-180" : ""}`} />
          </button>

          {isOpen && (
            <div className="absolute left-0 right-0 top-[calc(100%+4px)] z-30 rounded-lg border border-border bg-surface shadow-lg p-1.5 max-h-60 overflow-y-auto space-y-0.5">
              <div className="flex items-center justify-between px-2 py-1 border-b border-border mb-1">
                <button
                  type="button"
                  onClick={() =>
                    applyDeptChange(
                      panel,
                      deptOptions.map((d) => d.id)
                    )
                  }
                  className="text-xs font-semibold text-primary hover:underline cursor-pointer"
                >
                  Select all ({deptOptions.length})
                </button>
                <button
                  type="button"
                  onClick={() => applyDeptChange(panel, [])}
                  className="text-xs font-medium text-muted-foreground hover:text-foreground cursor-pointer"
                >
                  Clear
                </button>
              </div>
              {deptOptions.map((dept) => {
                const checked = selectedIds.includes(dept.id);
                return (
                  <label
                    key={dept.id}
                    className="flex items-center justify-between gap-2 px-2 py-1.5 rounded-md hover:bg-sunken cursor-pointer text-xs"
                  >
                    <span className="flex items-center gap-2 min-w-0">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleDept(panel, dept.id)}
                        className="h-3.5 w-3.5 rounded shrink-0"
                      />
                      <span className={`truncate ${checked ? "font-semibold text-foreground" : "text-foreground"}`}>
                        {dept.name}
                      </span>
                    </span>
                    <span className="text-[11px] text-muted-foreground shrink-0 tabular-nums">
                      {dept.userCount} user{dept.userCount === 1 ? "" : "s"}
                    </span>
                  </label>
                );
              })}
            </div>
          )}
        </div>

        {selectedIds.length > 0 && (
          <div className="flex flex-wrap items-center gap-1">
            {selectedIds.map((id) => (
              <span
                key={id}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-accent-soft text-primary border border-primary/25 font-semibold"
              >
                <span className="truncate max-w-[160px]">{deptNameById.get(id) || id}</span>
                <button
                  type="button"
                  aria-label={`Remove ${deptNameById.get(id) || id}`}
                  onClick={() =>
                    applyDeptChange(
                      panel,
                      selectedIds.filter((x) => x !== id)
                    )
                  }
                  className="hover:text-danger-text cursor-pointer"
                >
                  <X className="h-3 w-3" />
                </button>
              </span>
            ))}
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="space-y-3 rounded-lg border border-border bg-sunken/40 p-3.5 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="font-semibold text-sm text-foreground flex items-center gap-1.5">
          <Users className="h-4 w-4 text-primary" />
          <span>Design task handover on approval</span>
        </span>
        <span className="px-2 py-0.5 rounded-full bg-surface border border-border text-[11px] font-medium text-muted-foreground">
          Multi-select departments &amp; teams
        </span>
      </div>

      {/* Multi-select Department Dropdowns */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div className="space-y-1">
          <span className="font-semibold text-foreground block">Sending departments *</span>
          {renderDeptDropdown("SENDER")}
        </div>
        <div className="space-y-1">
          <span className="font-semibold text-foreground block">Receiving departments *</span>
          {renderDeptDropdown("RECEIVER")}
        </div>
      </div>

      {showScopeNote && onChangeTransferScopeNote && (
        <label className="block space-y-1">
          <span className="font-semibold text-foreground">Handoff scope note</span>
          <input
            type="text"
            value={transferScopeNote}
            onChange={(e) => onChangeTransferScopeNote(e.target.value)}
            placeholder="Optional instructions for Design task…"
            className="w-full h-10 sm:h-9 rounded-lg border border-border bg-surface px-2.5 text-xs text-foreground"
          />
        </label>
      )}

      {overlapDepts.length > 0 && (
        <div className="rounded-lg border border-warning-border bg-warning-soft px-3 py-2 text-warning-text flex items-start gap-2">
          <AlertCircle className="h-3.5 w-3.5 shrink-0 mt-0.5" />
          <span>
            Shared department selected ({overlapDepts.join(", ")}) — the same person cannot be selected in both Sender and Receiver teams.
          </span>
        </div>
      )}

      {/* Side-by-side Department-filtered Team Lists */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        {/* Sender team */}
        <div className="rounded-lg border border-border bg-surface overflow-hidden flex flex-col">
          <div className="px-3 py-2 border-b border-border bg-sunken/30 flex flex-wrap items-center justify-between gap-2">
            <span className="font-semibold text-foreground">Sender team ({senderTeamIds.length})</span>
            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={() => {
                  const next = Array.from(
                    new Set([...senderTeamIds, ...senderCandidates.filter((u) => !receiverSet.has(u.id)).map((u) => u.id)])
                  );
                  onChangeSenderTeamIds(next);
                }}
                className="font-semibold text-primary hover:underline cursor-pointer"
              >
                Select all
              </button>
              <button
                type="button"
                onClick={() => onChangeSenderTeamIds([])}
                className="font-medium text-muted-foreground hover:text-foreground cursor-pointer"
              >
                Clear
              </button>
            </div>
          </div>

          <div className="p-1.5 border-b border-border bg-surface">
            <div className="relative">
              <Search className="h-3.5 w-3.5 text-muted-foreground absolute left-2 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={senderSearch}
                onChange={(e) => setSenderSearch(e.target.value)}
                placeholder="Search sender (name or dept)…"
                className="w-full h-8 rounded border border-border bg-background pl-7 pr-2 text-xs"
              />
            </div>
          </div>

          <div className="max-h-52 overflow-y-auto p-1.5 space-y-1">
            {selectedSendingDeptIds.length === 0 ? (
              <div className="py-6 px-2 text-center text-muted-foreground">
                Select one or more sending departments above.
              </div>
            ) : senderCandidates.length === 0 ? (
              <div className="py-6 px-2 text-center text-muted-foreground">
                No matching users in selected sending departments.
              </div>
            ) : (
              senderCandidates.map((u) => {
                const checked = senderSet.has(u.id);
                const blocked = receiverSet.has(u.id);
                return (
                  <label
                    key={u.id}
                    className={`flex items-center justify-between gap-2 px-2 py-1.5 rounded-md border text-xs ${
                      checked
                        ? "bg-accent-soft border-primary/30 text-foreground font-medium"
                        : "border-transparent hover:bg-sunken text-foreground"
                    } ${blocked ? "opacity-55 cursor-not-allowed bg-sunken/50" : "cursor-pointer"}`}
                  >
                    <span className="flex items-center gap-2 min-w-0">
                      <input
                        type="checkbox"
                        checked={checked}
                        disabled={blocked}
                        onChange={(e) => {
                          if (blocked) return;
                          onChangeSenderTeamIds(
                            e.target.checked
                              ? Array.from(new Set([...senderTeamIds, u.id]))
                              : senderTeamIds.filter((x) => x !== u.id)
                          );
                        }}
                        className="h-3.5 w-3.5 rounded shrink-0"
                      />
                      <span className="truncate">{formatCandidateWithDepartment(u)}</span>
                    </span>
                    {blocked && (
                      <span className="px-1.5 py-0.5 rounded bg-sunken border border-border text-[10.5px] font-semibold text-muted-foreground shrink-0">
                        In receiver
                      </span>
                    )}
                  </label>
                );
              })
            )}
          </div>
        </div>

        {/* Receiver team */}
        <div className="rounded-lg border border-border bg-surface overflow-hidden flex flex-col">
          <div className="px-3 py-2 border-b border-border bg-sunken/30 flex flex-wrap items-center justify-between gap-2">
            <span className="font-semibold text-foreground">Receiver team ({receiverTeamIds.length})</span>
            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={() => {
                  const next = Array.from(
                    new Set([...receiverTeamIds, ...receiverCandidates.filter((u) => !senderSet.has(u.id)).map((u) => u.id)])
                  );
                  onChangeReceiverTeamIds(next);
                }}
                className="font-semibold text-primary hover:underline cursor-pointer"
              >
                Select all
              </button>
              <button
                type="button"
                onClick={() => onChangeReceiverTeamIds([])}
                className="font-medium text-muted-foreground hover:text-foreground cursor-pointer"
              >
                Clear
              </button>
            </div>
          </div>

          <div className="p-1.5 border-b border-border bg-surface">
            <div className="relative">
              <Search className="h-3.5 w-3.5 text-muted-foreground absolute left-2 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={receiverSearch}
                onChange={(e) => setReceiverSearch(e.target.value)}
                placeholder="Search receiver (name or dept)…"
                className="w-full h-8 rounded border border-border bg-background pl-7 pr-2 text-xs"
              />
            </div>
          </div>

          <div className="max-h-52 overflow-y-auto p-1.5 space-y-1">
            {selectedReceivingDeptIds.length === 0 ? (
              <div className="py-6 px-2 text-center text-muted-foreground">
                Select one or more receiving departments above to list users.
              </div>
            ) : receiverCandidates.length === 0 ? (
              <div className="py-6 px-2 text-center text-muted-foreground">
                No matching users in selected receiving departments.
              </div>
            ) : (
              receiverCandidates.map((u) => {
                const checked = receiverSet.has(u.id);
                const blocked = senderSet.has(u.id);
                return (
                  <label
                    key={u.id}
                    className={`flex items-center justify-between gap-2 px-2 py-1.5 rounded-md border text-xs ${
                      checked
                        ? "bg-accent-soft border-primary/30 text-foreground font-medium"
                        : "border-transparent hover:bg-sunken text-foreground"
                    } ${blocked ? "opacity-55 cursor-not-allowed bg-sunken/50" : "cursor-pointer"}`}
                  >
                    <span className="flex items-center gap-2 min-w-0">
                      <input
                        type="checkbox"
                        checked={checked}
                        disabled={blocked}
                        onChange={(e) => {
                          if (blocked) return;
                          onChangeReceiverTeamIds(
                            e.target.checked
                              ? Array.from(new Set([...receiverTeamIds, u.id]))
                              : receiverTeamIds.filter((x) => x !== u.id)
                          );
                        }}
                        className="h-3.5 w-3.5 rounded shrink-0"
                      />
                      <span className="truncate">{formatCandidateWithDepartment(u)}</span>
                    </span>
                    {blocked && (
                      <span className="px-1.5 py-0.5 rounded bg-sunken border border-border text-[10.5px] font-semibold text-muted-foreground shrink-0">
                        In sender
                      </span>
                    )}
                  </label>
                );
              })
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
