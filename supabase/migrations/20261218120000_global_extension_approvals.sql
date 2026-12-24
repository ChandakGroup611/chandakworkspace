-- Global Due-Date Extension Approvals across Tasks & Sub-tasks, Tickets, and Requirements
-- Preserves existing Task rows while adding entity polymorphism + approver date override metadata.

ALTER TABLE public.task_due_extension_requests
  ALTER COLUMN task_id DROP NOT NULL;

ALTER TABLE public.task_due_extension_requests
  ADD COLUMN IF NOT EXISTS entity_type TEXT NOT NULL DEFAULT 'TASK'
    CHECK (entity_type IN ('TASK', 'TICKET', 'REQUIREMENT')),
  ADD COLUMN IF NOT EXISTS entity_id UUID,
  ADD COLUMN IF NOT EXISTS original_end_date DATE,
  ADD COLUMN IF NOT EXISTS approved_end_date DATE,
  ADD COLUMN IF NOT EXISTS date_modified_by_approver BOOLEAN NOT NULL DEFAULT false;

UPDATE public.task_due_extension_requests
SET entity_id = task_id
WHERE entity_id IS NULL AND task_id IS NOT NULL;

UPDATE public.task_due_extension_requests
SET approved_end_date = requested_end_date
WHERE status = 'Approved' AND approved_end_date IS NULL;

CREATE INDEX IF NOT EXISTS idx_task_due_ext_req_entity_status
  ON public.task_due_extension_requests (entity_type, entity_id, status);

CREATE INDEX IF NOT EXISTS idx_task_due_ext_req_requester_created
  ON public.task_due_extension_requests (requested_by, created_at DESC);
