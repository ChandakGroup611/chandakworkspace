-- Chandak Meet — Red Flag & Readiness Task Tracker Core Schema, Masters & RLS
-- Covers: meet_tracker_sites, meet_tracker_teams, meet_tracker_categories,
--         meet_tracker_impacts, meet_tracker_statuses, meet_tracker_items,
--         meet_tracker_subitems, meet_tracker_timeline_logs.

BEGIN;

-- ============================================================================
-- 1. SITES / PROJECTS & TRACKS MASTER
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.meet_tracker_sites (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL,
  name text NOT NULL,
  site_type text NOT NULL DEFAULT 'PROJECT', -- PROJECT | CROSS_SITE
  wings text[] NOT NULL DEFAULT '{}'::text[],
  site_head_id uuid REFERENCES public.user_master(id) ON DELETE SET NULL,
  coordinator_id uuid REFERENCES public.user_master(id) ON DELETE SET NULL,
  sort_order integer NOT NULL DEFAULT 10,
  is_active boolean NOT NULL DEFAULT true,
  is_deleted boolean NOT NULL DEFAULT false,
  created_by uuid REFERENCES public.user_master(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES public.user_master(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_meet_tracker_sites_code
  ON public.meet_tracker_sites (upper(code)) WHERE is_deleted = false;

-- ============================================================================
-- 2. ACTION TEAMS / FUNCTIONAL OWNERS MASTER ("Action By")
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.meet_tracker_teams (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL,
  name text NOT NULL,
  description text,
  lead_user_id uuid REFERENCES public.user_master(id) ON DELETE SET NULL,
  escalation_user_id uuid REFERENCES public.user_master(id) ON DELETE SET NULL,
  member_user_ids uuid[] NOT NULL DEFAULT '{}'::uuid[],
  sort_order integer NOT NULL DEFAULT 10,
  is_active boolean NOT NULL DEFAULT true,
  is_deleted boolean NOT NULL DEFAULT false,
  created_by uuid REFERENCES public.user_master(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES public.user_master(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_meet_tracker_teams_code
  ON public.meet_tracker_teams (upper(code)) WHERE is_deleted = false;

-- ============================================================================
-- 3. ISSUE CATEGORIES MASTER
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.meet_tracker_categories (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL,
  name text NOT NULL,
  default_impact_code text NOT NULL DEFAULT 'HIGH',
  default_tat_days integer NOT NULL DEFAULT 7,
  sort_order integer NOT NULL DEFAULT 10,
  is_active boolean NOT NULL DEFAULT true,
  is_deleted boolean NOT NULL DEFAULT false,
  created_by uuid REFERENCES public.user_master(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES public.user_master(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_meet_tracker_categories_code
  ON public.meet_tracker_categories (upper(code)) WHERE is_deleted = false;

-- ============================================================================
-- 4. IMPACT & SLA RULES MASTER
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.meet_tracker_impacts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL,
  name text NOT NULL,
  color_hex text NOT NULL DEFAULT '#EF4444',
  remind_before_days integer NOT NULL DEFAULT 2,
  escalate_after_days integer NOT NULL DEFAULT 1,
  digest_frequency text NOT NULL DEFAULT 'WEEKLY',
  sort_order integer NOT NULL DEFAULT 10,
  is_active boolean NOT NULL DEFAULT true,
  is_deleted boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_meet_tracker_impacts_code
  ON public.meet_tracker_impacts (upper(code)) WHERE is_deleted = false;

-- ============================================================================
-- 5. DEDICATED TASK TRACKER STATUS MASTER
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.meet_tracker_statuses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL,
  name text NOT NULL,
  color_hex text NOT NULL DEFAULT '#64748B',
  is_default boolean NOT NULL DEFAULT false,
  is_terminal boolean NOT NULL DEFAULT false,
  sort_order integer NOT NULL DEFAULT 10,
  is_active boolean NOT NULL DEFAULT true,
  is_deleted boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_meet_tracker_statuses_code
  ON public.meet_tracker_statuses (upper(code)) WHERE is_deleted = false;

-- ============================================================================
-- 6. RED FLAGS & READINESS MILESTONE ITEMS
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.meet_tracker_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL,
  item_kind text NOT NULL DEFAULT 'RED_FLAG', -- RED_FLAG | READINESS_MILESTONE
  site_id uuid NOT NULL REFERENCES public.meet_tracker_sites(id) ON DELETE RESTRICT,
  serial_no integer NOT NULL DEFAULT 1,
  wing_label text,
  title text NOT NULL,
  description text,
  category_id uuid REFERENCES public.meet_tracker_categories(id) ON DELETE SET NULL,
  primary_team_id uuid REFERENCES public.meet_tracker_teams(id) ON DELETE SET NULL,
  secondary_team_id uuid REFERENCES public.meet_tracker_teams(id) ON DELETE SET NULL,
  action_by_label text,
  owner_id uuid REFERENCES public.user_master(id) ON DELETE SET NULL,
  secondary_owner_id uuid REFERENCES public.user_master(id) ON DELETE SET NULL,
  raised_by_id uuid REFERENCES public.user_master(id) ON DELETE SET NULL,
  impact_code text NOT NULL DEFAULT 'HIGH',
  status_code text NOT NULL DEFAULT 'OPEN',
  raised_on date NOT NULL DEFAULT CURRENT_DATE,
  original_target_date date,
  current_target_date date,
  target_mode text NOT NULL DEFAULT 'DATE', -- DATE | ACTION | INFO_ACTION | TBD
  target_revisions_count integer NOT NULL DEFAULT 0,
  latest_remarks text,
  remarks_as_of date,
  progress_percent integer NOT NULL DEFAULT 0,
  escalation_level integer NOT NULL DEFAULT 0,
  last_escalated_at timestamptz,
  linked_meeting_id uuid REFERENCES public.meet_meetings(id) ON DELETE SET NULL,
  linked_milestone_id uuid REFERENCES public.meet_tracker_items(id) ON DELETE SET NULL,
  closed_at timestamptz,
  closed_by uuid REFERENCES public.user_master(id) ON DELETE SET NULL,
  closure_remarks text,
  is_deleted boolean NOT NULL DEFAULT false,
  created_by uuid REFERENCES public.user_master(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES public.user_master(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_meet_tracker_items_code
  ON public.meet_tracker_items (upper(code)) WHERE is_deleted = false;

CREATE INDEX IF NOT EXISTS idx_meet_tracker_items_site_kind_status
  ON public.meet_tracker_items (is_deleted, item_kind, site_id, status_code, impact_code);

CREATE INDEX IF NOT EXISTS idx_meet_tracker_items_due_open
  ON public.meet_tracker_items (current_target_date, status_code)
  WHERE is_deleted = false;

-- ============================================================================
-- 7. SUB-ITEMS / DELIVERABLE BREAKDOWNS UNDER EACH RED FLAG
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.meet_tracker_subitems (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  item_id uuid NOT NULL REFERENCES public.meet_tracker_items(id) ON DELETE CASCADE,
  seq_no integer NOT NULL DEFAULT 1,
  wing_group text,
  title text NOT NULL,
  team_id uuid REFERENCES public.meet_tracker_teams(id) ON DELETE SET NULL,
  owner_id uuid REFERENCES public.user_master(id) ON DELETE SET NULL,
  raised_on date,
  original_target_date date,
  current_target_date date,
  revised_dates_history jsonb NOT NULL DEFAULT '[]'::jsonb,
  status_code text NOT NULL DEFAULT 'OPEN',
  remarks text,
  completed_at timestamptz,
  is_deleted boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_meet_tracker_subitems_item
  ON public.meet_tracker_subitems (item_id, seq_no) WHERE is_deleted = false;

-- ============================================================================
-- 8. IMMUTABLE TIMELINE & TARGET REVISION LOG
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.meet_tracker_timeline_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  item_id uuid NOT NULL REFERENCES public.meet_tracker_items(id) ON DELETE CASCADE,
  subitem_id uuid REFERENCES public.meet_tracker_subitems(id) ON DELETE CASCADE,
  event_type text NOT NULL, -- RAISED | ASSIGNED | TARGET_REVISED | REMARK_ADDED | STATUS_CHANGED | SUBITEM_ADDED | SUBITEM_COMPLETED | ESCALATED | MAIL_SENT | CLOSED | REOPENED
  event_date date NOT NULL DEFAULT CURRENT_DATE,
  old_value text,
  new_value text,
  slippage_days integer,
  note text,
  actor_id uuid REFERENCES public.user_master(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_meet_tracker_timeline_item_created
  ON public.meet_tracker_timeline_logs (item_id, created_at DESC);

-- ============================================================================
-- 9. ENABLE RLS & LEAST-PRIVILEGE CHANDAK_MEET POLICIES
-- ============================================================================
DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'meet_tracker_sites',
    'meet_tracker_teams',
    'meet_tracker_categories',
    'meet_tracker_impacts',
    'meet_tracker_statuses',
    'meet_tracker_items',
    'meet_tracker_subitems',
    'meet_tracker_timeline_logs'
  ]
  LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('DROP POLICY IF EXISTS p2_zero_service_all ON public.%I', t);
    EXECUTE format('CREATE POLICY p2_zero_service_all ON public.%I FOR ALL TO service_role USING (true) WITH CHECK (true)', t);

    EXECUTE format('DROP POLICY IF EXISTS p2_zero_meet_read ON public.%I', t);
    EXECUTE format('CREATE POLICY p2_zero_meet_read ON public.%I FOR SELECT TO authenticated USING (public.fn_is_super_admin() OR public.fn_has_module_access(''CHANDAK_MEET''::text))', t);

    EXECUTE format('DROP POLICY IF EXISTS p2_zero_meet_admin_write ON public.%I', t);
    EXECUTE format('CREATE POLICY p2_zero_meet_admin_write ON public.%I FOR ALL TO authenticated USING (public.fn_is_super_admin() OR public.fn_meet_is_admin(auth.uid()) OR public.fn_has_module_permission(''CHANDAK_MEET''::text, ''MEET_SETTINGS''::text)) WITH CHECK (public.fn_is_super_admin() OR public.fn_meet_is_admin(auth.uid()) OR public.fn_has_module_permission(''CHANDAK_MEET''::text, ''MEET_SETTINGS''::text))', t);
  END LOOP;
END $$;

-- ============================================================================
-- 10. SEED DEDICATED TASK TRACKER MASTERS
-- ============================================================================
INSERT INTO public.meet_tracker_sites (code, name, site_type, wings, sort_order)
SELECT v.code, v.name, v.site_type, v.wings, v.sort_order
FROM (VALUES
  ('SARVAM_JBN', 'SARVAM- JB NAGAR', 'PROJECT', ARRAY['Soc. ABCD','Sale DEF','Soc. A-wing','Sale D-wing'], 10),
  ('TREESOURUS_MLD', 'Treesourus - Malad', 'PROJECT', ARRAY['Tower 1','Tower 2','Entrance Lobby','Tower B'], 20),
  ('VANSHAM_KRN', 'Vansham - Kripa Nagar', 'PROJECT', ARRAY['Plot A','Plot B','Tower 1','Tower 2','Tower 4'], 30),
  ('KALINA_TRACK', 'Kalina - Track Chandak', 'PROJECT', ARRAY['Commercial Plot','SRA Yogiraj Wing C'], 40),
  ('KALINA_2', 'Kalina 2', 'PROJECT', ARRAY['Main Plot'], 50),
  ('HIGHSCAPE_CHM', 'Highscape City - CHEMBUR', 'PROJECT', ARRAY['Tower 5','Tower 6','Sale Building','SRA-4 B-Wing','SRA-4 C-Wing','NTA Area'], 60),
  ('NISHCHAY', 'NISHCHAY', 'PROJECT', ARRAY['Hostel','PTC','Parking Tower'], 70),
  ('GREENAIRY_MAG', 'Greenairy Magathane', 'PROJECT', ARRAY['Sale','Rehab Wing A','Rehab Wing B & C','Society','Greenbiz Commercial'], 80),
  ('SAFETY', 'Safety', 'CROSS_SITE', ARRAY['All Sites'], 90),
  ('QUALITY', 'Quality', 'CROSS_SITE', ARRAY['All Sites'], 100)
) AS v(code, name, site_type, wings, sort_order)
WHERE NOT EXISTS (
  SELECT 1 FROM public.meet_tracker_sites s WHERE s.is_deleted = false AND upper(s.code) = upper(v.code)
);

INSERT INTO public.meet_tracker_teams (code, name, description, sort_order)
SELECT v.code, v.name, v.description, v.sort_order
FROM (VALUES
  ('LIAISONING', 'Liaisoning', 'Municipal approvals, tree/utility/hutment shifting, IOD, CC & OC', 10),
  ('DESIGN', 'Design', 'Architectural, Structural, MEP drawings, GFC releases & shell plans', 20),
  ('CONTRACTS', 'Contracts', 'Vendor finalisation, BOQ packages, tenders & work orders', 30),
  ('PURCHASE', 'Purchase', 'Material procurement, play/gym vendors & commercial confirmations', 40),
  ('SITE_TEAM', 'Site Team', 'Sample flats, site sign-offs, execution & readiness works', 50),
  ('MEP_DESIGN', 'MEP Design', 'MEP consultants, BOQ specs, HVAC/fire/lighting packages', 60),
  ('SAFETY', 'Safety', 'Cross-site EHS, fire hose lines, monsoon safety & stability', 70),
  ('QUALITY', 'Quality', 'QA/QC concrete testing, density checks & NCR debit notes', 80)
) AS v(code, name, description, sort_order)
WHERE NOT EXISTS (
  SELECT 1 FROM public.meet_tracker_teams t WHERE t.is_deleted = false AND upper(t.code) = upper(v.code)
);

INSERT INTO public.meet_tracker_categories (code, name, default_impact_code, default_tat_days, sort_order)
SELECT v.code, v.name, v.default_impact_code, v.default_tat_days, v.sort_order
FROM (VALUES
  ('DRAWING_REQ', 'Drawing Requirement', 'HIGH', 7, 10),
  ('VENDOR_WO', 'Vendor / Work Order', 'HIGH', 10, 20),
  ('LIAISONING_NOC', 'Liaisoning / Statutory Approval', 'HIGH', 14, 30),
  ('HUTMENT_UTILITY', 'Hutment / Tree / Utility Shifting', 'HIGH', 15, 40),
  ('SAMPLE_SIGNOFF', 'Sample & Sign-off', 'HIGH', 7, 50),
  ('SITE_EXECUTION', 'Site Execution & Amenity', 'HIGH', 10, 60),
  ('SAFETY_DIR', 'Safety Directive', 'HIGH', 7, 70),
  ('QUALITY_COMP', 'Quality & Inspection', 'HIGH', 7, 80),
  ('READINESS_OC', 'Readiness & OC Milestone', 'HIGH', 14, 90)
) AS v(code, name, default_impact_code, default_tat_days, sort_order)
WHERE NOT EXISTS (
  SELECT 1 FROM public.meet_tracker_categories c WHERE c.is_deleted = false AND upper(c.code) = upper(v.code)
);

INSERT INTO public.meet_tracker_impacts (code, name, color_hex, remind_before_days, escalate_after_days, digest_frequency, sort_order)
SELECT v.code, v.name, v.color_hex, v.remind_before_days, v.escalate_after_days, v.digest_frequency, v.sort_order
FROM (VALUES
  ('HIGH', 'High impact', '#EF4444', 3, 1, 'DAILY', 10),
  ('MEDIUM', 'Medium', '#F97316', 2, 3, 'WEEKLY', 20),
  ('LOW', 'Low', '#EAB308', 1, 7, 'WEEKLY', 30),
  ('INFO', 'Info / Action', '#3B82F6', 1, 0, 'WEEKLY', 40)
) AS v(code, name, color_hex, remind_before_days, escalate_after_days, digest_frequency, sort_order)
WHERE NOT EXISTS (
  SELECT 1 FROM public.meet_tracker_impacts i WHERE i.is_deleted = false AND upper(i.code) = upper(v.code)
);

INSERT INTO public.meet_tracker_statuses (code, name, color_hex, is_default, is_terminal, sort_order)
SELECT v.code, v.name, v.color_hex, v.is_default, v.is_terminal, v.sort_order
FROM (VALUES
  ('OPEN', 'Open', '#EF4444', true, false, 10),
  ('IN_PROGRESS', 'In Progress', '#3B82F6', false, false, 20),
  ('AWAITING_INPUTS', 'Awaiting Inputs', '#F59E0B', false, false, 30),
  ('ON_HOLD', 'On Hold', '#64748B', false, false, 40),
  ('CLOSED', 'Closed', '#10B981', false, true, 50),
  ('DROPPED', 'Dropped', '#94A3B8', false, true, 60)
) AS v(code, name, color_hex, is_default, is_terminal, sort_order)
WHERE NOT EXISTS (
  SELECT 1 FROM public.meet_tracker_statuses s WHERE s.is_deleted = false AND upper(s.code) = upper(v.code)
);

-- Seed default Weekly Digest & Mail Automation config in core_module_settings
INSERT INTO public.core_module_settings (module_key, key, value_json, updated_at)
VALUES (
  'meet',
  'tracker_mail_config',
  jsonb_build_object(
    'weekly_digest_enabled', true,
    'weekly_digest_weekday', 'MONDAY',
    'weekly_digest_time_ist', '09:00',
    'due_soon_enabled', true,
    'overdue_escalation_enabled', true,
    'target_revision_alert_enabled', true,
    'recipient_user_ids', '[]'::jsonb
  ),
  now()
)
ON CONFLICT (module_key, key) DO NOTHING;

-- Seed default email templates & rules under Chandak Meet for Task Tracker events
INSERT INTO public.email_templates (module, event, template_name, subject, html_body, is_active)
SELECT 'Meet', v.event, 'Meet · ' || v.event, v.subject, v.html_body, true
FROM (VALUES
  ('Tracker assigned', '[Red Flag {{task_code}}] {{site_name}}: {{task_title}}', '<p>Dear {{recipient_name}},</p><p>A new Red Flag / Task Tracker item has been assigned to you:</p><p><b>Site:</b> {{site_name}}<br><b>Team:</b> {{action_team}}<br><b>Impact:</b> {{impact_label}}<br><b>Issue:</b> {{task_title}}<br><b>Target Date:</b> {{due_date}}</p><p>Remarks: {{remarks}}</p><p><a href="{{link}}">Open in Chandak Meet Task Tracker</a></p>'),
  ('Tracker target revised', '[Target Date Revised] {{task_code}} ({{site_name}}): {{old_due_date}} -> {{due_date}}', '<p>Dear {{recipient_name}},</p><p>The target date for <b>{{task_code}} — {{task_title}}</b> ({{site_name}}) has been revised:</p><p><b>Previous Target:</b> <s>{{old_due_date}}</s><br><b>New Target:</b> {{due_date}} ({{revision_count}} revision(s), {{slippage_days}} day(s) slippage)<br><b>Reason:</b> {{reason}}</p><p><a href="{{link}}">Review Timeline History</a></p>'),
  ('Tracker due soon', '[Due Soon] {{task_code}} ({{site_name}}) due on {{due_date}}', '<p>Dear {{recipient_name}},</p><p>Reminder: Red Flag <b>{{task_code}} — {{task_title}}</b> for <b>{{site_name}}</b> is due on <b>{{due_date}}</b>.</p><p>Current Remarks: {{remarks}}</p><p><a href="{{link}}">Update Progress</a></p>'),
  ('Tracker overdue', '[OVERDUE {{impact_label}}] {{task_code}} ({{site_name}}) was due {{due_date}}', '<p>Dear {{recipient_name}},</p><p>Red Flag <b>{{task_code}} — {{task_title}}</b> ({{site_name}}, {{action_team}}) has crossed its target date <b>{{due_date}}</b> ({{slippage_days}} day(s) overdue).</p><p>Latest Remarks: {{remarks}}</p><p><a href="{{link}}">Update Status or Revise Target</a></p>'),
  ('Tracker weekly digest', '[Weekly Red Flag Review] {{open_count}} Open / {{high_impact_count}} High Impact Sites Summary', '<p>Dear {{recipient_name}},</p><p>Here is your weekly Chandak Meet Task Tracker digest:</p><pre>{{summary_list}}</pre><p><a href="{{link}}">Open Full Red Flag Task Tracker</a></p>'),
  ('Tracker closed', '[Closed] {{task_code}} ({{site_name}}): {{task_title}}', '<p>Dear {{recipient_name}},</p><p>Red Flag <b>{{task_code}} — {{task_title}}</b> for <b>{{site_name}}</b> has been marked <b>Closed</b>.</p><p>Closure Remarks: {{reason}}</p><p><a href="{{link}}">View in Task Tracker</a></p>')
) AS v(event, subject, html_body)
WHERE NOT EXISTS (
  SELECT 1 FROM public.email_templates et WHERE lower(et.module) = 'meet' AND lower(et.event) = lower(v.event)
);

INSERT INTO public.notification_rules (module, event, recipient_type, status_trigger, is_active)
SELECT 'Meet', v.event, v.recipients::jsonb, 'ANY', true
FROM (VALUES
  ('Tracker assigned', '["Tracker owner","Team lead","Site head"]'),
  ('Tracker target revised', '["Site head","Escalation head","Tracker owner"]'),
  ('Tracker due soon', '["Tracker owner","Secondary owner","Team lead"]'),
  ('Tracker overdue', '["Tracker owner","Team lead","Site head","Escalation head"]'),
  ('Tracker weekly digest', '["Digest recipients","Site head","Escalation head"]'),
  ('Tracker closed', '["Site head","Raised by","Tracker owner"]')
) AS v(event, recipients)
WHERE NOT EXISTS (
  SELECT 1 FROM public.notification_rules nr WHERE lower(nr.module) = 'meet' AND lower(nr.event) = lower(v.event)
);

COMMIT;
