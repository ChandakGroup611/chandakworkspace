<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

## Deployment (read before touching deploy files)

Rules for `.github/workflows/deploy.yml` and `public/sys-deploy-c7a8b9e1.php` are in `.agents/AGENTS.md`, section "Zero-Downtime Deployment". In short: releases swap in by rename (never unpack over the live app), never kill all node processes, never upload or rewrite `.htaccess` in place, deploy only by pushing to `main`.

## UI/UX standard (read before building or changing any screen)

`.agents/rules/ui-standard.md` is the one UI/UX standard for every agent: page blueprints (home, list, record, form) with reference implementations, sentence case and plain words, dates (`07 Dec 2026`, India "today"), money with ₹ and unit, phone behaviour, and a checklist. Show the owner a preview before changing layout or behaviour.
