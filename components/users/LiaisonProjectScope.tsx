"use client";

import ChandakLoader from "@/components/ui/ChandakLoader";
import React, { useEffect, useState } from "react";
import { listLiaisonProjectsForAccess } from "@/lib/actions/liaison";

/** Project picker for Liaison Tracker access scope, used by the Users screens. */
export function LiaisonProjectScope({ value, onChange }: { value: string[]; onChange: (ids: string[]) => void }) {
  const [projects, setProjects] = useState<{ id: string; code: string; name: string }[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    listLiaisonProjectsForAccess().then((res) => {
      if (!alive) return;
      if (res.success) setProjects(res.data);
      else setError(res.error);
    });
    return () => {
      alive = false;
    };
  }, []);

  return (
    <div className="ml-6 mt-2.5 space-y-1.5 rounded-lg border border-border bg-surface p-2.5 text-[12px]">
      <div className="font-semibold text-foreground">Liaison projects</div>
      {error && <p className="text-danger-text">{error}</p>}
      {!error && projects === null && <div className="flex w-full justify-center py-6"><ChandakLoader size="sm" subtitle="Loading projects…" /></div>}
      {projects && projects.length === 0 && <p className="text-muted">No Liaison projects yet. Add them in Liaison Tracker, Masters.</p>}
      {projects && projects.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {projects.map((p) => {
            const checked = value.includes(p.id);
            return (
              <label key={p.id} className={`inline-flex cursor-pointer items-center gap-1.5 rounded border px-2 py-1 ${checked ? "border-primary bg-primary/10 font-semibold text-primary" : "border-border"}`}>
                <input type="checkbox" checked={checked} onChange={() => onChange(checked ? value.filter((x) => x !== p.id) : [...value, p.id])} />
                <span>{p.name}</span>
              </label>
            );
          })}
        </div>
      )}
    </div>
  );
}
