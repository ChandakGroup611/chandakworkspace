"use client";

import React, { useState } from "react";
import Link from "next/link";
import { ArrowRight, Building2 } from "lucide-react";

export interface ProjectBudgetOption {
  id: number;
  name: string;
  code: string;
  location: string | null;
  towerCount: number;
  tone: "new" | "draft" | "locked" | "next";
  label: string;
  detail: string;
  cta: string;
  href: string;
}

export function CreateBudgetProjectPicker({
  options,
  hasAnyProjects,
}: {
  options: ProjectBudgetOption[];
  hasAnyProjects: boolean;
}) {
  const [selectedId, setSelectedId] = useState<string>("");
  const selected = options.find((o) => String(o.id) === selectedId) ?? null;

  if (options.length === 0) {
    return (
      <div className="space-y-3">
        <p className="sub">
          {hasAnyProjects
            ? "You do not have permission to create a budget for any project. Ask the budget administrator for the Budget preparer role."
            : "No projects are set up yet. Register a project with its towers and master details in Administration → Masters first."}
        </p>
        {!hasAnyProjects && (
          <Link href="/budget/admin/masters?tab=projects" className="btn-action primary inline-flex items-center gap-1.5">
            <span>Open Masters → Projects</span>
            <ArrowRight className="h-3.5 w-3.5" aria-hidden />
          </Link>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="max-w-md space-y-1.5">
        <label htmlFor="cb-project-select" className="block text-xs font-semibold text-foreground">
          Project
        </label>
        <select
          id="cb-project-select"
          value={selectedId}
          onChange={(e) => setSelectedId(e.target.value)}
          className="w-full h-10 rounded-lg border border-border bg-surface px-3 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary/30"
        >
          <option value="">Select a project…</option>
          {options.map((opt) => (
            <option key={opt.id} value={String(opt.id)}>
              {opt.name} ({opt.code}) — {opt.label}
            </option>
          ))}
        </select>
      </div>

      {selected && (
        <div className="rounded-lg border border-border bg-surface p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1 min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <Building2 className="h-4 w-4 text-muted-foreground shrink-0" aria-hidden />
              <span className="text-sm font-semibold text-foreground">{selected.name}</span>
              <span className="text-xs font-mono text-muted-foreground">{selected.code}</span>
              <span
                className={`chip ${
                  selected.tone === "draft" ? "warn" : selected.tone === "next" ? "ok" : ""
                }`}
              >
                {selected.label}
              </span>
            </div>
            <p className="text-xs text-muted-foreground">
              {selected.location ? `${selected.location} · ` : ""}
              {selected.towerCount} {selected.towerCount === 1 ? "tower" : "towers"} configured
            </p>
            <p className="text-xs text-foreground pt-0.5">{selected.detail}</p>
          </div>
          <div className="shrink-0">
            <Link
              href={selected.href}
              className={`btn-action ${selected.tone === "locked" ? "" : "primary"} big inline-flex items-center gap-1.5`}
            >
              <span>{selected.cta}</span>
              <ArrowRight className="h-4 w-4" aria-hidden />
            </Link>
          </div>
        </div>
      )}

      <p className="text-xs text-muted-foreground">
        Need to add a new project with its towers and master details?{" "}
        <Link href="/budget/admin/masters?tab=projects" className="underline hover:text-foreground">
          Manage projects in Masters
        </Link>
        .
      </p>
    </div>
  );
}
