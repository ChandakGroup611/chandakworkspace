-- Approved fix: allow physical permanent deletion from Recycle Bin / Trash / Purged Records
-- while keeping append-only audit logs completely immutable.

-- 1. dmac_drawing_floors & dmac_drawing_revisions: cascade delete when a drawing is permanently purged
ALTER TABLE public.dmac_drawing_floors
  DROP CONSTRAINT IF EXISTS dmac_drawing_floors_drawing_id_fkey;
ALTER TABLE public.dmac_drawing_floors
  ADD CONSTRAINT dmac_drawing_floors_drawing_id_fkey
  FOREIGN KEY (drawing_id) REFERENCES public.dmac_drawings(id) ON DELETE CASCADE;

ALTER TABLE public.dmac_drawing_revisions
  DROP CONSTRAINT IF EXISTS dmac_drawing_revisions_drawing_id_fkey;
ALTER TABLE public.dmac_drawing_revisions
  ADD CONSTRAINT dmac_drawing_revisions_drawing_id_fkey
  FOREIGN KEY (drawing_id) REFERENCES public.dmac_drawings(id) ON DELETE CASCADE;

-- 2. drawing_coordination_audit_logs: preserve append-only audit rows with tracker_id SET NULL on purge
ALTER TABLE public.drawing_coordination_audit_logs
  ALTER COLUMN tracker_id DROP NOT NULL;
ALTER TABLE public.drawing_coordination_audit_logs
  DROP CONSTRAINT IF EXISTS drawing_coordination_audit_logs_tracker_id_fkey;
ALTER TABLE public.drawing_coordination_audit_logs
  ADD CONSTRAINT drawing_coordination_audit_logs_tracker_id_fkey
  FOREIGN KEY (tracker_id) REFERENCES public.drawing_coordination_tracker(id) ON DELETE SET NULL;

-- 3. ticket_comments: cascade delete comments when a ticket is permanently purged
ALTER TABLE public.ticket_comments
  DROP CONSTRAINT IF EXISTS ticket_comments_ticket_id_fkey;
ALTER TABLE public.ticket_comments
  ADD CONSTRAINT ticket_comments_ticket_id_fkey
  FOREIGN KEY (ticket_id) REFERENCES public.tickets(id) ON DELETE CASCADE;
