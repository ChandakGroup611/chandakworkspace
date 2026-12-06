-- Super-Admin Design & Tracking Trash Soft-Delete & Cascade Batch Support
-- Covers dmac_drawings (incl. Approved / GFC), drawing_coordination_tracker,
-- dmac_transmittals, design_transmittals, design_rfis, design_expected_deliverables
-- under public.delete_batches for atomic trash & restore.

BEGIN;

ALTER TABLE public.dmac_drawings
  ADD COLUMN IF NOT EXISTS deleted_by uuid REFERENCES public.user_master(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS delete_reason text,
  ADD COLUMN IF NOT EXISTS delete_batch_id uuid REFERENCES public.delete_batches(id) ON DELETE SET NULL;

ALTER TABLE public.drawing_coordination_tracker
  ADD COLUMN IF NOT EXISTS is_deleted boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS deleted_at timestamptz,
  ADD COLUMN IF NOT EXISTS deleted_by uuid REFERENCES public.user_master(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS delete_reason text,
  ADD COLUMN IF NOT EXISTS delete_batch_id uuid REFERENCES public.delete_batches(id) ON DELETE SET NULL;

ALTER TABLE public.dmac_transmittals
  ADD COLUMN IF NOT EXISTS is_deleted boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS deleted_at timestamptz,
  ADD COLUMN IF NOT EXISTS deleted_by uuid REFERENCES public.user_master(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS delete_reason text,
  ADD COLUMN IF NOT EXISTS delete_batch_id uuid REFERENCES public.delete_batches(id) ON DELETE SET NULL;

ALTER TABLE public.design_transmittals
  ADD COLUMN IF NOT EXISTS is_deleted boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS deleted_at timestamptz,
  ADD COLUMN IF NOT EXISTS deleted_by uuid REFERENCES public.user_master(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS delete_reason text,
  ADD COLUMN IF NOT EXISTS delete_batch_id uuid REFERENCES public.delete_batches(id) ON DELETE SET NULL;

ALTER TABLE public.design_rfis
  ADD COLUMN IF NOT EXISTS is_deleted boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS deleted_at timestamptz,
  ADD COLUMN IF NOT EXISTS deleted_by uuid REFERENCES public.user_master(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS delete_reason text,
  ADD COLUMN IF NOT EXISTS delete_batch_id uuid REFERENCES public.delete_batches(id) ON DELETE SET NULL;

ALTER TABLE public.design_expected_deliverables
  ADD COLUMN IF NOT EXISTS deleted_at timestamptz,
  ADD COLUMN IF NOT EXISTS deleted_by uuid REFERENCES public.user_master(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS delete_reason text,
  ADD COLUMN IF NOT EXISTS delete_batch_id uuid REFERENCES public.delete_batches(id) ON DELETE SET NULL;

-- Partial indexes for Trash bin & batch restore/purge lookups
CREATE INDEX IF NOT EXISTS idx_dmac_drawings_deleted_batch
  ON public.dmac_drawings (deleted_at, delete_batch_id)
  WHERE deleted_at IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_drawing_coordination_tracker_deleted_batch
  ON public.drawing_coordination_tracker (is_deleted, delete_batch_id)
  WHERE is_deleted = true;

CREATE INDEX IF NOT EXISTS idx_dmac_transmittals_deleted_batch
  ON public.dmac_transmittals (is_deleted, delete_batch_id)
  WHERE is_deleted = true;

CREATE INDEX IF NOT EXISTS idx_design_transmittals_deleted_batch
  ON public.design_transmittals (is_deleted, delete_batch_id)
  WHERE is_deleted = true;

CREATE INDEX IF NOT EXISTS idx_design_rfis_deleted_batch
  ON public.design_rfis (is_deleted, delete_batch_id)
  WHERE is_deleted = true;

CREATE INDEX IF NOT EXISTS idx_design_expected_deliverables_deleted_batch
  ON public.design_expected_deliverables (is_deleted, delete_batch_id)
  WHERE is_deleted = true;

COMMIT;
