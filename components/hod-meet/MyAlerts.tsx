"use client";

import React, { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "react-toastify";
import { X } from "lucide-react";
import { showActionError } from "@/components/hod-meet/shared/actionError";
import { Card, fieldClass } from "@/components/hod-meet/bits";
import { deleteHodScheduledExport, saveHodMyDigest, type HodMyPrefs } from "@/lib/actions/hod-meet";

const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const ITEMS = [
  { id: "overdue", label: "My overdue tasks" },
  { id: "due_soon", label: "Due in the next 7 days" },
  { id: "no_date", label: "Tasks with no due date" },
];

/** Each person's own digest email and scheduled exports. */
export function MyAlerts({ prefs }: { prefs: HodMyPrefs }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [digest, setDigest] = useState(prefs.digest);
  const [day, setDay] = useState(prefs.digest_day);
  const [items, setItems] = useState(prefs.digest_items);
  if (!prefs.ready) return null;
  return (
    <div className="mb-4">
      <Card title="My alerts">
        <div className="grid gap-4 lg:grid-cols-2">
          <div>
            <h3 className="text-[13.5px] font-semibold">Digest email</h3>
            <p className="mb-2 text-[12.5px] text-subtle">A short summary of your own open tasks, after 9 AM.</p>
            <div className="flex flex-wrap gap-2">
              <select value={digest} onChange={(e) => setDigest(e.target.value)} aria-label="How often" className="h-10 rounded-md border border-border bg-surface px-2 text-[13.5px] sm:h-9">
                <option value="off">Off</option>
                <option value="daily">Every day</option>
                <option value="weekly">Once a week</option>
              </select>
              {digest === "weekly" && (
                <select value={day} onChange={(e) => setDay(Number(e.target.value))} aria-label="Day" className="h-10 rounded-md border border-border bg-surface px-2 text-[13.5px] sm:h-9">
                  {DAYS.map((d, i) => <option key={d} value={i}>{d}</option>)}
                </select>
              )}
            </div>
            {digest !== "off" && (
              <div className="mt-2 space-y-1">
                {ITEMS.map((it) => (
                  <label key={it.id} className="flex items-center gap-2 text-[13.5px]">
                    <input type="checkbox" checked={items.includes(it.id)} onChange={() => setItems(items.includes(it.id) ? items.filter((x) => x !== it.id) : [...items, it.id])} /> {it.label}
                  </label>
                ))}
              </div>
            )}
            <button
              type="button"
              disabled={pending}
              onClick={() =>
                start(async () => {
                  const r = await saveHodMyDigest({ digest, digest_day: day, digest_items: items });
                  if (!r.success) return showActionError(r.error);
                  toast.success("Digest saved");
                })
              }
              className="mt-2 inline-flex h-10 items-center rounded-md bg-primary px-4 text-[14px] font-semibold text-primary-foreground disabled:opacity-50 sm:h-9"
            >
              Save digest
            </button>
          </div>
          <div>
            <h3 className="text-[13.5px] font-semibold">Scheduled exports</h3>
            <p className="mb-2 text-[12.5px] text-subtle">
              Set one up from <Link href="/leadership-action-meeting/tasks" className="text-primary hover:underline">Tasks</Link>: filter the list, then choose Schedule. You get a link to the Excel file.
            </p>
            {prefs.exports.length === 0 ? (
              <p className="text-[13px] text-muted">None yet.</p>
            ) : (
              <ul className="divide-y divide-border rounded-md border border-border">
                {prefs.exports.map((x) => (
                  <li key={x.id} className="flex items-center gap-2 px-3 py-1.5 text-[13.5px]">
                    <Link href={`/leadership-action-meeting/tasks${x.query ? `?${x.query}` : ""}`} className="min-w-0 flex-1 truncate hover:underline">{x.name}</Link>
                    <span className="text-[12px] text-muted">{x.frequency}</span>
                    <button
                      type="button"
                      aria-label={`Stop ${x.name}`}
                      disabled={pending}
                      onClick={() =>
                        start(async () => {
                          const r = await deleteHodScheduledExport(x.id);
                          if (!r.success) return showActionError(r.error);
                          router.refresh();
                        })
                      }
                      className="inline-flex h-8 w-8 items-center justify-center rounded text-muted hover:text-danger-text"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </Card>
    </div>
  );
}
