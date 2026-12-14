-- ============================================================================
-- Migration: Phase 1 — Date Extension for Workspaces, Sub-workspaces, Tasks & Sub-tasks
-- Preserves original_start_date & original_end_date while keeping active
-- end_date synchronized so all SLA, overdue, and report views track extended dates.
-- ============================================================================

ALTER TABLE public.tasks
  ADD COLUMN IF NOT EXISTS original_start_date DATE NULL,
  ADD COLUMN IF NOT EXISTS original_end_date DATE NULL,
  ADD COLUMN IF NOT EXISTS extended_start_date DATE NULL,
  ADD COLUMN IF NOT EXISTS extended_end_date DATE NULL,
  ADD COLUMN IF NOT EXISTS extended_days INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS extension_count INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS last_extended_at TIMESTAMPTZ NULL,
  ADD COLUMN IF NOT EXISTS last_extended_by UUID NULL REFERENCES auth.users(id);

ALTER TABLE public.workspaces
  ADD COLUMN IF NOT EXISTS original_start_date DATE NULL,
  ADD COLUMN IF NOT EXISTS original_end_date DATE NULL,
  ADD COLUMN IF NOT EXISTS extended_start_date DATE NULL,
  ADD COLUMN IF NOT EXISTS extended_end_date DATE NULL,
  ADD COLUMN IF NOT EXISTS extended_days INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS extension_count INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS last_extended_at TIMESTAMPTZ NULL,
  ADD COLUMN IF NOT EXISTS last_extended_by UUID NULL REFERENCES auth.users(id);

CREATE INDEX IF NOT EXISTS idx_tasks_date_extended
  ON public.tasks (workspace_id, extended_end_date)
  WHERE is_deleted = false AND extension_count > 0;

CREATE INDEX IF NOT EXISTS idx_workspaces_date_extended
  ON public.workspaces (parent_workspace_id, extended_end_date)
  WHERE is_deleted = false AND extension_count > 0;
