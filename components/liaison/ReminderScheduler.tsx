"use client";

import React, { useMemo, useState } from "react";
import { Bell, ChevronDown, X } from "lucide-react";
import { AppButton } from "@/components/ui/AppButton";

const REMINDER_TYPES = ["None", "Daily", "On", "Before", "After"] as const;
const OFFSET_OPTIONS = [1, 2, 3, 5, 7, 14] as const;
const NOTIFY_ROLES = [
  "Project Owner",
  "Task Owner",
  "Task Created By",
  "Task Watchers",
  "Reporting Manager of Task Owner",
] as const;

type ReminderType = (typeof REMINDER_TYPES)[number];

interface ParsedReminder {
  type: ReminderType;
  days: number;
  time: string;
  notify: string[];
}

function parseReminder(raw: string): ParsedReminder {
  const s = (raw || "").trim();
  if (!s || s === "None" || s === "No reminder") {
    return { type: "None", days: 1, time: "10:00", notify: [] };
  }
  const lower = s.toLowerCase();
  let type: ReminderType = "Before";
  if (lower.startsWith("daily")) type = "Daily";
  else if (lower.startsWith("on ")) type = "On";
  else if (lower.includes("after")) type = "After";
  else type = "Before";

  const dayMatch = s.match(/(\d+)\s*day/i);
  const days = dayMatch ? Math.max(1, Number(dayMatch[1])) : 1;

  const timeMatch = s.match(/(\d{1,2}:\d{2})/);
  const time = timeMatch ? timeMatch[1].padStart(5, "0") : "10:00";

  const notify: string[] = [];
  const notifyMatch = s.match(/Notify:\s*([^|]+)/i);
  if (notifyMatch) {
    for (const part of notifyMatch[1].split(",").map((x) => x.trim()).filter(Boolean)) {
      notify.push(part);
    }
  }
  return { type, days, time, notify };
}

function formatReminder(r: ParsedReminder): string {
  if (r.type === "None") return "No reminder";
  const prefix =
    r.type === "Daily"
      ? `Daily at ${r.time}`
      : r.type === "On"
        ? `On due date at ${r.time}`
        : `${r.days} day${r.days === 1 ? "" : "s"} ${r.type.toLowerCase()} at ${r.time}`;
  return r.notify.length > 0 ? `${prefix} | Notify: ${r.notify.join(", ")}` : prefix;
}

export function ReminderScheduler({
  value,
  onChange,
}: {
  value: string;
  onChange: (next: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<ParsedReminder>(() => parseReminder(value));

  const summary = useMemo(() => {
    const p = parseReminder(value);
    return p.type === "None" ? "None" : formatReminder(p);
  }, [value]);

  const toggleNotify = (role: string) => {
    setDraft((prev) => ({
      ...prev,
      notify: prev.notify.includes(role)
        ? prev.notify.filter((x) => x !== role)
        : [...prev.notify, role],
    }));
  };

  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => {
          setDraft(parseReminder(value));
          setOpen((v) => !v);
        }}
        className="flex h-10 w-full items-center justify-between gap-2 rounded-md border border-border bg-surface px-3 text-left text-[13px] text-foreground hover:border-primary/40 sm:h-9 cursor-pointer"
      >
        <span className="flex min-w-0 items-center gap-1.5 truncate">
          <Bell className="h-3.5 w-3.5 shrink-0 text-primary" aria-hidden />
          <span className="truncate">{summary}</span>
        </span>
        <ChevronDown className="h-3.5 w-3.5 shrink-0 text-muted" aria-hidden />
      </button>

      {open && (
        <div className="absolute left-0 top-11 z-[var(--z-popover)] w-[330px] max-w-[calc(100vw-2rem)] rounded-xl border border-border bg-surface p-4 shadow-lg">
          <div className="mb-3 flex items-center justify-between">
            <span className="text-[13px] font-semibold text-heading">Reminder Scheduler</span>
            <button
              type="button"
              aria-label="Close reminder scheduler"
              onClick={() => setOpen(false)}
              className="rounded-md p-1 text-muted hover:bg-surface-hover hover:text-foreground cursor-pointer"
            >
              <X className="h-3.5 w-3.5" aria-hidden />
            </button>
          </div>

          <div className="space-y-3">
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="mb-1 block text-[11.5px] font-semibold text-subtle">
                  Reminder Type
                </label>
                <select
                  value={draft.type}
                  onChange={(e) => setDraft((prev) => ({ ...prev, type: e.target.value as ReminderType }))}
                  className="h-9 w-full rounded-md border border-border bg-surface px-2 text-[12.5px]"
                >
                  {REMINDER_TYPES.map((t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-[11.5px] font-semibold text-subtle">
                  Days offset
                </label>
                <select
                  value={draft.days}
                  disabled={draft.type === "None" || draft.type === "Daily" || draft.type === "On"}
                  onChange={(e) => setDraft((prev) => ({ ...prev, days: Number(e.target.value) || 1 }))}
                  className="h-9 w-full rounded-md border border-border bg-surface px-2 text-[12.5px] disabled:opacity-50"
                >
                  {draft.type === "None" || draft.type === "Daily" || draft.type === "On" ? (
                    <option value={0}>NA</option>
                  ) : (
                    OFFSET_OPTIONS.map((d) => (
                      <option key={d} value={d}>
                        {d} day{d === 1 ? "" : "s"}
                      </option>
                    ))
                  )}
                </select>
              </div>
            </div>

            {draft.type !== "None" && (
              <>
                <div>
                  <label className="mb-1 block text-[11.5px] font-semibold text-subtle">
                    Time
                  </label>
                  <input
                    type="time"
                    value={draft.time}
                    onChange={(e) => setDraft((prev) => ({ ...prev, time: e.target.value || "10:00" }))}
                    className="h-9 w-full rounded-md border border-border bg-surface px-2.5 text-[12.5px]"
                  />
                </div>

                <div>
                  <label className="mb-1.5 block text-[11.5px] font-semibold text-subtle">
                    Notify users associated with the Task
                  </label>
                  <div className="space-y-1.5 rounded-md border border-border bg-sunken/50 p-2">
                    {NOTIFY_ROLES.map((role) => (
                      <label
                        key={role}
                        className="flex items-center gap-2 text-[12px] text-foreground cursor-pointer"
                      >
                        <input
                          type="checkbox"
                          checked={draft.notify.includes(role)}
                          onChange={() => toggleNotify(role)}
                          className="h-3.5 w-3.5 rounded border-border accent-primary"
                        />
                        <span>{role}</span>
                      </label>
                    ))}
                  </div>
                </div>
              </>
            )}

            <div className="flex items-center justify-end gap-2 pt-1">
              <AppButton
                type="button"
                size="sm"
                variant="secondary"
                onClick={() => {
                  onChange("No reminder");
                  setOpen(false);
                }}
              >
                Clear
              </AppButton>
              <AppButton
                type="button"
                size="sm"
                variant="primary"
                onClick={() => {
                  onChange(formatReminder(draft));
                  setOpen(false);
                }}
              >
                Set Reminder
              </AppButton>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
