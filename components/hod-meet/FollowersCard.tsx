"use client";

import React, { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "react-toastify";
import { showActionError } from "@/components/hod-meet/shared/actionError";
import { Card } from "@/components/hod-meet/bits";
import { setHodFollowers } from "@/lib/actions/hod-meet";
import type { HodPerson } from "@/lib/hod-meet/constants";

/** Followers get the same alerts as the owner and helpers. Anyone can follow; editors can pick followers. */
export function FollowersCard({ taskId, followers, following, ready, people, canPick }: { taskId: string; followers: HodPerson[]; following: boolean; ready: boolean; people: HodPerson[]; canPick: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [picking, setPicking] = useState(false);
  const [chosen, setChosen] = useState<string[]>(followers.map((f) => f.id));
  if (!ready) return null;
  const run = (arg: Parameters<typeof setHodFollowers>[1], msg: string) =>
    start(async () => {
      const r = await setHodFollowers(taskId, arg);
      if (!r.success) return showActionError(r.error);
      toast.success(msg);
      setPicking(false);
      router.refresh();
    });
  return (
    <Card
      title="Followers"
      action={
        <button type="button" disabled={pending} onClick={() => run(following ? "me-off" : "me-on", following ? "You stopped following" : "You are following this task")} className="text-[12.5px] font-medium text-primary hover:underline">
          {following ? "Stop following" : "Follow"}
        </button>
      }
    >
      {followers.length ? <p className="text-[13.5px]">{followers.map((f) => f.name).join(", ")}</p> : <p className="text-[13px] text-muted">Nobody follows this task yet.</p>}
      {canPick && !picking && (
        <button type="button" onClick={() => setPicking(true)} className="mt-2 text-[12.5px] font-medium text-primary hover:underline">Choose followers</button>
      )}
      {picking && (
        <div className="mt-2 space-y-2">
          <ul className="max-h-56 space-y-1 overflow-y-auto rounded-md border border-border p-2">
            {people.map((p) => (
              <li key={p.id}>
                <label className="flex min-h-[36px] items-center gap-2 text-[13.5px]">
                  <input type="checkbox" checked={chosen.includes(p.id)} onChange={(e) => setChosen((c) => (e.target.checked ? [...c, p.id] : c.filter((x) => x !== p.id)))} className="h-4 w-4" />
                  {p.name}
                </label>
              </li>
            ))}
          </ul>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setPicking(false)} className="h-9 rounded-md border border-border px-3 text-[13px]">Cancel</button>
            <button type="button" disabled={pending} onClick={() => run(chosen, "Followers saved")} className="h-9 rounded-md bg-primary px-3 text-[13px] font-semibold text-primary-foreground">Save</button>
          </div>
        </div>
      )}
    </Card>
  );
}
