<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

## Deployment (read before touching deploy files)

Rules for `.github/workflows/deploy.yml` and `public/sys-deploy-c7a8b9e1.php` are in `.agents/AGENTS.md`, section "Zero-Downtime Deployment". In short: releases swap in by rename (never unpack over the live app), never kill all node processes, never upload or rewrite `.htaccess` in place, deploy only by pushing to `main`.

## UI/UX standard (read before building or changing any screen)

`.agents/rules/ui-standard.md` is the one UI/UX standard for every agent: page blueprints (home, list, record, form) with reference implementations, sentence case and plain words, dates (`07 Dec 2026`, India "today"), money with ₹ and unit, phone behaviour, and a checklist. Show the owner a preview before changing layout or behaviour.

## Universal User Scope Standard (read before touching ANY user picker, hierarchy, or new module)

`.agents/rules/user-scope-governance.md` and `docs/USER_SCOPE_GOVERNANCE_REPORT.md` define the non-negotiable user scope rules across the entire platform: zero global `user_master` pickers, zero cross-scope visibility across modules/projects/departments, zero upward unions across Workspace -> Sub-workspace -> Task -> Sub-task (strict top-down narrowing only), zero silent auto-enrollment on backend writes, and a mandatory 10-point Pre-Merge Scope Gate for every new feature or new main module.
