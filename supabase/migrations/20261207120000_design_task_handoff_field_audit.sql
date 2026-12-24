-- Design Register -> Design Task -> Approval -> Cross-Department Scope & Team Handoff -> Auto-Received -> Field Audit
-- Additive migration: Coordination teams/scope columns, missing statuses, immutable field-to-field audit logs, matrix diff snapshots

-- 1. Extend drawing_coordination_tracker with Sender/Receiver Team arrays, Scope notes & Auto-Received tracking
ALTER TABLE public.drawing_coordination_tracker
  ADD COLUMN IF NOT EXISTS sender_department_id UUID REFERENCES public.design_departments(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS sender_team_ids UUID[] NOT NULL DEFAULT '{}'::uuid[],
  ADD COLUMN IF NOT EXISTS receiver_team_ids UUID[] NOT NULL DEFAULT '{}'::uuid[],
  ADD COLUMN IF NOT EXISTS transfer_scope_note TEXT,
  ADD COLUMN IF NOT EXISTS auto_received_on_view_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS viewed_revision_no INT,
  ADD COLUMN IF NOT EXISTS reapproval_required_on_revision BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS last_accepted_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS last_accepted_by UUID;

CREATE INDEX IF NOT EXISTS idx_dct_receiving_dept ON public.drawing_coordination_tracker (receiving_department_id) WHERE is_closed = false;
CREATE INDEX IF NOT EXISTS idx_dct_sender_dept ON public.drawing_coordination_tracker (sender_department_id) WHERE is_closed = false;
CREATE INDEX IF NOT EXISTS idx_dct_curr_dept ON public.drawing_coordination_tracker (current_responsible_department_id) WHERE is_closed = false;
CREATE INDEX IF NOT EXISTS idx_dct_sender_team_gin ON public.drawing_coordination_tracker USING GIN (sender_team_ids);
CREATE INDEX IF NOT EXISTS idx_dct_receiver_team_gin ON public.drawing_coordination_tracker USING GIN (receiver_team_ids);

-- 2. Seed missing coordination statuses and query outcome cleanly
INSERT INTO public.drawing_coordination_statuses (code, name, task_status_code, color, is_terminal, sort_order)
VALUES
  ('PENDING_UPLOAD', 'Pending Upload', 'TO DO', '#94A3B8', false, 0),
  ('QUERY_RAISED', 'Query / Clarification Raised', 'FOLLOW UP', '#F59E0B', false, 8),
  ('DESIGN_ACCEPTED', 'Design Accepted', 'CLOSED', '#059669', true, 13)
ON CONFLICT (code) DO NOTHING;

INSERT INTO public.drawing_review_outcomes (code, name, target_coordination_status, requires_comment, sort_order)
VALUES
  ('QUERY_RAISED', 'Raise Query / Clarification to Sender', 'QUERY_RAISED', true, 2)
ON CONFLICT (code) DO NOTHING;

-- 3. Append-Only Field-to-Field Audit Log Table (tracks exact old -> new field values across Register, Task, Approval, Team & Transfer)
CREATE TABLE IF NOT EXISTS public.design_field_audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  drawing_id UUID NOT NULL,
  drawing_number TEXT NOT NULL DEFAULT '',
  tracker_id UUID,
  task_id UUID,
  revision_no INT NOT NULL DEFAULT 0,
  entity_type TEXT NOT NULL DEFAULT 'DRAWING',
  action TEXT NOT NULL,
  field_name TEXT NOT NULL,
  field_label TEXT NOT NULL,
  old_value TEXT,
  new_value TEXT,
  old_display TEXT,
  new_display TEXT,
  reason TEXT,
  actor_id UUID,
  actor_name TEXT,
  actor_email TEXT,
  actor_department_id UUID,
  actor_department_name TEXT,
  details JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_dfal_drawing ON public.design_field_audit_logs (drawing_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_dfal_task ON public.design_field_audit_logs (task_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_dfal_tracker ON public.design_field_audit_logs (tracker_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_dfal_field ON public.design_field_audit_logs (field_name);

CREATE OR REPLACE FUNCTION public.trg_enforce_design_field_audit_immutability()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'Design field audit logs are strictly append-only.';
END $$;

DROP TRIGGER IF EXISTS trg_design_field_audit_immutable ON public.design_field_audit_logs;
CREATE TRIGGER trg_design_field_audit_immutable
  BEFORE UPDATE OR DELETE ON public.design_field_audit_logs
  FOR EACH ROW EXECUTE FUNCTION public.trg_enforce_design_field_audit_immutability();

ALTER TABLE public.design_field_audit_logs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.design_field_audit_logs FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.design_field_audit_logs TO service_role;
REVOKE TRUNCATE ON TABLE public.design_field_audit_logs FROM service_role;

-- 4. Persist JSONB diff snapshots on existing design_matrix_audit_logs
ALTER TABLE public.design_matrix_audit_logs
  ADD COLUMN IF NOT EXISTS previous_value JSONB,
  ADD COLUMN IF NOT EXISTS new_value JSONB;

-- 5. Seed Notification Templates & Rules for Auto-Received, Query, Dept Transfer & Acceptance
INSERT INTO public.email_templates (module, event, template_name, subject, html_body, is_active)
SELECT v.module, v.event, v.template_name, v.subject, v.html_body, true
FROM (VALUES
  ('Design', 'Drawing Auto-Received on View', 'Drawing Auto-Received on View', 'Drawing Viewed & Marked Received: {{drawing_number}} ({{revision}})', '<p><strong>{{actor_name}}</strong> from <strong>{{responsible_department}}</strong> opened drawing <strong>{{drawing_number}}</strong> ({{drawing_title}}), automatically marking status as <strong>Received</strong>.</p><p><a href="{{link}}">Open Design Task</a></p>'),
  ('Design', 'Drawing Query Raised', 'Drawing Query Raised', 'Query Raised on Drawing: {{drawing_number}} ({{revision}})', '<p><strong>{{actor_name}}</strong> raised a query on <strong>{{drawing_number}}</strong> ({{drawing_title}}):</p><p>{{remarks}}</p><p><a href="{{link}}">Respond or Upload Revision</a></p>'),
  ('Design', 'Drawing Department Transferred', 'Drawing Department Transferred', 'Design Task Transferred to {{responsible_department}}: {{drawing_number}} ({{revision}})', '<p><strong>{{actor_name}}</strong> transferred <strong>{{drawing_number}}</strong> ({{drawing_title}}) into <strong>{{responsible_department}}</strong> scope.</p><p>{{remarks}}</p><p><a href="{{link}}">Open Design Task</a></p>'),
  ('Design', 'Drawing Accepted', 'Drawing Accepted', 'Design Accepted: {{drawing_number}} ({{revision}})', '<p><strong>{{actor_name}}</strong> accepted drawing <strong>{{drawing_number}}</strong> ({{revision}}).</p><p><a href="{{link}}">View Design Task</a></p>')
) AS v(module, event, template_name, subject, html_body)
WHERE NOT EXISTS (
  SELECT 1 FROM public.email_templates et
  WHERE et.module = v.module AND et.event = v.event
);

INSERT INTO public.notification_rules (module, event, status_trigger, recipient_type, delivery_method, is_active)
SELECT v.module, v.event, NULL, v.recipient_type::jsonb, '["email","in_app"]'::jsonb, true
FROM (VALUES
  ('Design', 'Drawing Auto-Received on View', '["Designer"]'),
  ('Design', 'Drawing Query Raised', '["Designer","Reviewers"]'),
  ('Design', 'Drawing Department Transferred', '["Designer","Reviewers"]'),
  ('Design', 'Drawing Accepted', '["Designer","Reviewers"]')
) AS v(module, event, recipient_type)
WHERE NOT EXISTS (
  SELECT 1 FROM public.notification_rules nr
  WHERE nr.module = v.module AND nr.event = v.event
);
