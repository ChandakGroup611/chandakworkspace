-- Approved follow-up: allow ON DELETE SET NULL cascade to null out tracker_id
-- on drawing_coordination_audit_logs when a trashed tracker row is permanently purged.
-- Every other column remains strictly immutable, and DELETE remains forbidden.

CREATE OR REPLACE FUNCTION public.trg_enforce_drawing_coord_audit_immutability()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF TG_OP = 'UPDATE'
     AND NEW.tracker_id IS NULL
     AND OLD.tracker_id IS NOT NULL
     AND NEW.id = OLD.id
     AND NEW.drawing_id = OLD.drawing_id
     AND NEW.drawing_number = OLD.drawing_number
     AND NEW.rev_no = OLD.rev_no
     AND NEW.task_id IS NOT DISTINCT FROM OLD.task_id
     AND NEW.previous_status IS NOT DISTINCT FROM OLD.previous_status
     AND NEW.new_status IS NOT DISTINCT FROM OLD.new_status
     AND NEW.action = OLD.action
     AND NEW.actor_id IS NOT DISTINCT FROM OLD.actor_id
     AND NEW.actor_email IS NOT DISTINCT FROM OLD.actor_email
     AND NEW.actor_department_id IS NOT DISTINCT FROM OLD.actor_department_id
     AND NEW.previous_responsible_department_id IS NOT DISTINCT FROM OLD.previous_responsible_department_id
     AND NEW.new_responsible_department_id IS NOT DISTINCT FROM OLD.new_responsible_department_id
     AND NEW.previous_responsible_user_id IS NOT DISTINCT FROM OLD.previous_responsible_user_id
     AND NEW.new_responsible_user_id IS NOT DISTINCT FROM OLD.new_responsible_user_id
     AND NEW.details = OLD.details
     AND NEW.created_at = OLD.created_at
  THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'Drawing coordination audit logs are strictly append-only.';
END $$;

-- Allow revision children and schedule items to cascade/set-null when a drawing is permanently purged
ALTER TABLE public.dmac_revision_files
  DROP CONSTRAINT IF EXISTS dmac_revision_files_revision_id_fkey;
ALTER TABLE public.dmac_revision_files
  ADD CONSTRAINT dmac_revision_files_revision_id_fkey
  FOREIGN KEY (revision_id) REFERENCES public.dmac_drawing_revisions(id) ON DELETE CASCADE;

ALTER TABLE public.dmac_review_steps
  DROP CONSTRAINT IF EXISTS dmac_review_steps_revision_id_fkey;
ALTER TABLE public.dmac_review_steps
  ADD CONSTRAINT dmac_review_steps_revision_id_fkey
  FOREIGN KEY (revision_id) REFERENCES public.dmac_drawing_revisions(id) ON DELETE CASCADE;

ALTER TABLE public.dmac_drawing_comments
  DROP CONSTRAINT IF EXISTS dmac_drawing_comments_revision_id_fkey;
ALTER TABLE public.dmac_drawing_comments
  ADD CONSTRAINT dmac_drawing_comments_revision_id_fkey
  FOREIGN KEY (revision_id) REFERENCES public.dmac_drawing_revisions(id) ON DELETE CASCADE;

ALTER TABLE public.dmac_drawing_comments
  DROP CONSTRAINT IF EXISTS dmac_drawing_comments_resolved_in_revision_id_fkey;
ALTER TABLE public.dmac_drawing_comments
  ADD CONSTRAINT dmac_drawing_comments_resolved_in_revision_id_fkey
  FOREIGN KEY (resolved_in_revision_id) REFERENCES public.dmac_drawing_revisions(id) ON DELETE SET NULL;

ALTER TABLE public.dmac_comment_threads
  DROP CONSTRAINT IF EXISTS dmac_comment_threads_revision_id_fkey;
ALTER TABLE public.dmac_comment_threads
  ADD CONSTRAINT dmac_comment_threads_revision_id_fkey
  FOREIGN KEY (revision_id) REFERENCES public.dmac_drawing_revisions(id) ON DELETE CASCADE;

ALTER TABLE public.dmac_transmittal_items
  DROP CONSTRAINT IF EXISTS dmac_transmittal_items_revision_id_fkey;
ALTER TABLE public.dmac_transmittal_items
  ADD CONSTRAINT dmac_transmittal_items_revision_id_fkey
  FOREIGN KEY (revision_id) REFERENCES public.dmac_drawing_revisions(id) ON DELETE CASCADE;

ALTER TABLE public.dms_share_items
  DROP CONSTRAINT IF EXISTS dms_share_items_drawing_revision_id_fkey;
ALTER TABLE public.dms_share_items
  ADD CONSTRAINT dms_share_items_drawing_revision_id_fkey
  FOREIGN KEY (drawing_revision_id) REFERENCES public.dmac_drawing_revisions(id) ON DELETE CASCADE;

ALTER TABLE public.dmac_drawing_schedule_items
  DROP CONSTRAINT IF EXISTS dmac_drawing_schedule_items_drawing_id_fkey;
ALTER TABLE public.dmac_drawing_schedule_items
  ADD CONSTRAINT dmac_drawing_schedule_items_drawing_id_fkey
  FOREIGN KEY (drawing_id) REFERENCES public.dmac_drawings(id) ON DELETE CASCADE;

