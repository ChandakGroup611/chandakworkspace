-- ============================================================================
-- Migration: 20261210190000_liaison_tracker_module.sql
-- Description: Liaison Tracker (LIAISON) module: registration, RBAC roles, masters,
--              cases, stages, tasks, task comments and the per-task audit log.
-- Access model (same as AUDIT_LENS / AMC): every read and write goes through server
-- actions that use the service role after module-wise checks (canLiaison + project scope).
-- RLS is enabled with no policies, so the anon and authenticated roles cannot reach these
-- tables directly. The task audit log is insert-only, enforced by trigger.
-- ============================================================================

-- 1. Register the module
INSERT INTO public.modules_master (code, name, description, icon, route_path, display_order, is_active)
VALUES ('LIAISON', 'Liaison Tracker',
        'Approvals and permissions with authorities, project-wise: cases, stages, tasks, letters, documents and follow-ups',
        'Landmark', '/liaison', 9, true)
ON CONFLICT (code) DO UPDATE SET
  name = EXCLUDED.name, description = EXCLUDED.description, icon = EXCLUDED.icon,
  route_path = EXCLUDED.route_path, display_order = EXCLUDED.display_order, is_active = true;

-- 2. Roles (mirror lib/modules/manifests/liaison.manifest.ts defaultPolicies)
INSERT INTO public.module_roles (module_code, role_code, name, description, permissions, is_system)
VALUES
('LIAISON', 'STANDARD', 'Liaison viewer', 'Views cases, stages, tasks and documents in their projects.',
  ARRAY['LIAISON_VIEW'], true),
('LIAISON', 'LIAISON_EXECUTIVE', 'Liaison executive', 'Runs files and visits offices: adds tasks, edits own tasks, updates stages, uploads letters, logs follow-ups and payments.',
  ARRAY['LIAISON_VIEW','LIAISON_TASK_CREATE','LIAISON_TASK_EDIT','LIAISON_STAGE_UPDATE','LIAISON_DOC_UPLOAD','LIAISON_FOLLOWUP','LIAISON_PAYMENT_RECORD'], false),
('LIAISON', 'LIAISON_MANAGER', 'Liaison manager', 'Leads liaison for projects: opens cases, assigns work, approves marked stages, deletes tasks, exports reports.',
  ARRAY['LIAISON_VIEW','LIAISON_TASK_CREATE','LIAISON_TASK_EDIT','LIAISON_TASK_DELETE','LIAISON_CASE_CREATE','LIAISON_CASE_EDIT','LIAISON_STAGE_UPDATE','LIAISON_DOC_UPLOAD','LIAISON_FOLLOWUP','LIAISON_PAYMENT_RECORD','LIAISON_APPROVE','LIAISON_EXPORT'], false),
('LIAISON', 'LIAISON_MANAGEMENT', 'Management', 'Top management: every option by default, across their projects.',
  ARRAY['LIAISON_VIEW','LIAISON_TASK_CREATE','LIAISON_TASK_EDIT','LIAISON_TASK_DELETE','LIAISON_CASE_CREATE','LIAISON_CASE_EDIT','LIAISON_STAGE_UPDATE','LIAISON_DOC_UPLOAD','LIAISON_FOLLOWUP','LIAISON_PAYMENT_RECORD','LIAISON_APPROVE','LIAISON_EXPORT','LIAISON_DELETE','LIAISON_MASTERS','LIAISON_MANAGE'], false),
('LIAISON', 'LIAISON_ADMIN', 'Liaison admin', 'Module owner: everything, including masters and access settings.',
  ARRAY['LIAISON_VIEW','LIAISON_TASK_CREATE','LIAISON_TASK_EDIT','LIAISON_TASK_DELETE','LIAISON_CASE_CREATE','LIAISON_CASE_EDIT','LIAISON_STAGE_UPDATE','LIAISON_DOC_UPLOAD','LIAISON_FOLLOWUP','LIAISON_PAYMENT_RECORD','LIAISON_APPROVE','LIAISON_EXPORT','LIAISON_DELETE','LIAISON_MASTERS','LIAISON_MANAGE'], false)
ON CONFLICT (module_code, role_code) DO UPDATE SET
  name = EXCLUDED.name, description = EXCLUDED.description, permissions = EXCLUDED.permissions, is_system = EXCLUDED.is_system;

-- 3. Super admins get the admin role so the module appears for them; everyone else is
--    granted access through Users / IAM as today.
INSERT INTO public.user_module_access (user_id, module_code, role_code, scope, is_default)
SELECT um.id, 'LIAISON', 'LIAISON_ADMIN', '{"type": "all"}'::jsonb, false
FROM public.user_master um
JOIN public.roles r ON r.id = um.role_id
WHERE um.is_deleted = false AND um.is_active = true AND upper(r.code) IN ('SUPER_ADMIN', 'ROLE_SUPER_ADMIN')
ON CONFLICT (user_id, module_code, dashboard_key) DO NOTHING;

-- 4. Masters
CREATE TABLE IF NOT EXISTS public.liaison_projects (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code TEXT NOT NULL,
  name TEXT NOT NULL,
  location TEXT,
  company_name TEXT,
  developer TEXT,
  project_head_id UUID REFERENCES public.user_master(id),
  start_date DATE,
  target_date DATE,
  status TEXT NOT NULL DEFAULT 'Active' CHECK (status IN ('Active', 'On hold', 'Completed', 'Archived')),
  is_deleted BOOLEAN NOT NULL DEFAULT false,
  created_by UUID REFERENCES public.user_master(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS liaison_projects_code_uq ON public.liaison_projects (lower(code)) WHERE is_deleted = false;

CREATE TABLE IF NOT EXISTS public.liaison_sub_projects (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id UUID NOT NULL REFERENCES public.liaison_projects(id),
  code TEXT,
  name TEXT NOT NULL,
  scope TEXT,
  in_charge_id UUID REFERENCES public.user_master(id),
  target_date DATE,
  status TEXT NOT NULL DEFAULT 'Active' CHECK (status IN ('Active', 'On hold', 'Completed', 'Archived')),
  is_deleted BOOLEAN NOT NULL DEFAULT false,
  created_by UUID REFERENCES public.user_master(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS liaison_sub_projects_project_idx ON public.liaison_sub_projects (project_id) WHERE is_deleted = false;

CREATE TABLE IF NOT EXISTS public.liaison_authorities (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  authority_type TEXT NOT NULL DEFAULT 'Other' CHECK (authority_type IN ('Central PSU', 'State authority', 'Municipal', 'Police', 'Utility', 'Registration', 'Other')),
  parent_body TEXT,
  address TEXT,
  website TEXT,
  visiting_hours TEXT,
  is_deleted BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS liaison_authorities_name_uq ON public.liaison_authorities (lower(name)) WHERE is_deleted = false;

CREATE TABLE IF NOT EXISTS public.liaison_authority_contacts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  authority_id UUID NOT NULL REFERENCES public.liaison_authorities(id),
  name TEXT NOT NULL,
  designation TEXT,
  phone TEXT,
  email TEXT,
  notes TEXT,
  last_met_on DATE,
  is_deleted BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS liaison_authority_contacts_auth_idx ON public.liaison_authority_contacts (authority_id) WHERE is_deleted = false;

CREATE TABLE IF NOT EXISTS public.liaison_types (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'Other' CHECK (category IN ('Lease or allotment', 'NOC', 'Permission', 'Registration', 'Utility', 'Renewal', 'Other')),
  default_authority_id UUID REFERENCES public.liaison_authorities(id),
  is_deleted BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS liaison_types_name_uq ON public.liaison_types (lower(name)) WHERE is_deleted = false;

CREATE TABLE IF NOT EXISTS public.liaison_process_templates (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  liaison_type_id UUID REFERENCES public.liaison_types(id),
  name TEXT NOT NULL,
  description TEXT,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.liaison_template_stages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  template_id UUID NOT NULL REFERENCES public.liaison_process_templates(id) ON DELETE CASCADE,
  seq INT NOT NULL,
  name TEXT NOT NULL,
  responsible_party TEXT,
  authority_id UUID REFERENCES public.liaison_authorities(id),
  default_days INT NOT NULL DEFAULT 1 CHECK (default_days >= 1),
  is_milestone BOOLEAN NOT NULL DEFAULT false,
  needs_approval BOOLEAN NOT NULL DEFAULT false,
  UNIQUE (template_id, seq)
);

-- 5. Cases and stages
CREATE SEQUENCE IF NOT EXISTS public.liaison_case_no_seq;
CREATE TABLE IF NOT EXISTS public.liaison_cases (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  case_no TEXT NOT NULL UNIQUE DEFAULT ('LC-' || lpad(nextval('public.liaison_case_no_seq')::text, 3, '0')),
  title TEXT NOT NULL,
  project_id UUID NOT NULL REFERENCES public.liaison_projects(id),
  sub_project_id UUID REFERENCES public.liaison_sub_projects(id),
  liaison_type_id UUID REFERENCES public.liaison_types(id),
  template_id UUID REFERENCES public.liaison_process_templates(id),
  company_name TEXT,
  route TEXT,
  owner_id UUID REFERENCES public.user_master(id),
  manager_id UUID REFERENCES public.user_master(id),
  start_date DATE,
  target_date DATE,
  status TEXT NOT NULL DEFAULT 'Open' CHECK (status IN ('Open', 'Waiting on authority', 'On hold', 'Closed', 'Dropped')),
  priority TEXT NOT NULL DEFAULT 'Medium' CHECK (priority IN ('High', 'Medium', 'Low')),
  closed_at TIMESTAMPTZ,
  is_deleted BOOLEAN NOT NULL DEFAULT false,
  created_by UUID REFERENCES public.user_master(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS liaison_cases_project_idx ON public.liaison_cases (project_id) WHERE is_deleted = false;

CREATE TABLE IF NOT EXISTS public.liaison_case_stages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  case_id UUID NOT NULL REFERENCES public.liaison_cases(id) ON DELETE CASCADE,
  seq INT NOT NULL,
  name TEXT NOT NULL,
  responsible_party TEXT,
  authority_id UUID REFERENCES public.liaison_authorities(id),
  planned_start DATE,
  planned_end DATE,
  actual_start DATE,
  actual_end DATE,
  status TEXT NOT NULL DEFAULT 'Not started' CHECK (status IN ('Not started', 'In progress', 'Waiting on authority', 'Done', 'Skipped')),
  is_milestone BOOLEAN NOT NULL DEFAULT false,
  needs_approval BOOLEAN NOT NULL DEFAULT false,
  approved_by UUID REFERENCES public.user_master(id),
  approved_at TIMESTAMPTZ,
  remarks TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (case_id, seq)
);

-- 6. Tasks
CREATE TABLE IF NOT EXISTS public.liaison_tasks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  task_no BIGSERIAL UNIQUE,
  title TEXT NOT NULL CHECK (length(btrim(title)) > 0),
  description TEXT,
  task_type TEXT NOT NULL CHECK (task_type IN ('Authority visit', 'Letter or submission', 'Follow-up call', 'Meeting', 'Document collection', 'Site inspection', 'Payment', 'Internal approval', 'Drafting', 'Other')),
  priority TEXT NOT NULL DEFAULT 'Medium' CHECK (priority IN ('High', 'Medium', 'Low')),
  status TEXT NOT NULL DEFAULT 'Open' CHECK (status IN ('Open', 'In progress', 'Waiting on authority', 'On hold', 'Done')),
  project_id UUID NOT NULL REFERENCES public.liaison_projects(id),
  sub_project_id UUID REFERENCES public.liaison_sub_projects(id),
  case_id UUID REFERENCES public.liaison_cases(id),
  stage_id UUID REFERENCES public.liaison_case_stages(id),
  authority_id UUID REFERENCES public.liaison_authorities(id),
  contact_id UUID REFERENCES public.liaison_authority_contacts(id),
  owner_id UUID NOT NULL REFERENCES public.user_master(id),
  co_owner_ids UUID[] NOT NULL DEFAULT '{}',
  watcher_ids UUID[] NOT NULL DEFAULT '{}',
  reviewer_id UUID REFERENCES public.user_master(id),
  department_id UUID REFERENCES public.departments(id),
  start_date DATE,
  due_date DATE NOT NULL,
  due_time TEXT,
  reminder TEXT NOT NULL DEFAULT '1 day before, 9:00 am',
  repeat_rule TEXT NOT NULL DEFAULT 'Does not repeat',
  estimated_hours NUMERIC(6,2) CHECK (estimated_hours IS NULL OR estimated_hours >= 0),
  depends_on_task_id UUID REFERENCES public.liaison_tasks(id),
  needs_approval BOOLEAN NOT NULL DEFAULT false,
  approval_status TEXT CHECK (approval_status IN ('Pending', 'Approved', 'Rejected')),
  expected_outcome TEXT,
  location TEXT,
  expected_cost NUMERIC(14,2) CHECK (expected_cost IS NULL OR expected_cost >= 0),
  tags TEXT[] NOT NULL DEFAULT '{}',
  checklist JSONB NOT NULL DEFAULT '[]'::jsonb,
  linked_documents TEXT[] NOT NULL DEFAULT '{}',
  completed_at TIMESTAMPTZ,
  completed_by UUID REFERENCES public.user_master(id),
  is_deleted BOOLEAN NOT NULL DEFAULT false,
  deleted_at TIMESTAMPTZ,
  deleted_by UUID REFERENCES public.user_master(id),
  delete_reason TEXT,
  created_by UUID REFERENCES public.user_master(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_by UUID REFERENCES public.user_master(id),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT liaison_tasks_dates_ck CHECK (start_date IS NULL OR due_date >= start_date)
);
CREATE INDEX IF NOT EXISTS liaison_tasks_project_idx ON public.liaison_tasks (project_id, status) WHERE is_deleted = false;
CREATE INDEX IF NOT EXISTS liaison_tasks_owner_idx ON public.liaison_tasks (owner_id, due_date) WHERE is_deleted = false;
CREATE INDEX IF NOT EXISTS liaison_tasks_case_idx ON public.liaison_tasks (case_id) WHERE is_deleted = false;

CREATE TABLE IF NOT EXISTS public.liaison_task_comments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  task_id UUID NOT NULL REFERENCES public.liaison_tasks(id),
  author_id UUID REFERENCES public.user_master(id),
  body TEXT NOT NULL CHECK (length(btrim(body)) > 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS liaison_task_comments_task_idx ON public.liaison_task_comments (task_id, created_at);

-- 7. Per-task audit log (pattern of design_field_audit_logs). Insert-only.
CREATE TABLE IF NOT EXISTS public.liaison_task_audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  task_id UUID NOT NULL REFERENCES public.liaison_tasks(id),
  task_no BIGINT,
  action TEXT NOT NULL,
  field_name TEXT NOT NULL DEFAULT '',
  field_label TEXT NOT NULL DEFAULT '',
  old_display TEXT,
  new_display TEXT,
  reason TEXT,
  actor_id UUID,
  actor_name TEXT,
  actor_email TEXT,
  actor_role TEXT,
  actor_department_name TEXT,
  source TEXT NOT NULL DEFAULT 'Web',
  ip_address TEXT,
  user_agent TEXT,
  details JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS liaison_task_audit_task_idx ON public.liaison_task_audit_logs (task_id, created_at DESC);

CREATE OR REPLACE FUNCTION public.liaison_task_audit_immutable()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'liaison_task_audit_logs is append-only';
END $$;
DROP TRIGGER IF EXISTS liaison_task_audit_no_change ON public.liaison_task_audit_logs;
CREATE TRIGGER liaison_task_audit_no_change BEFORE UPDATE OR DELETE ON public.liaison_task_audit_logs
  FOR EACH ROW EXECUTE FUNCTION public.liaison_task_audit_immutable();

-- 8. RLS: enabled, no policies (service-role server actions only)
DO $$
DECLARE tbl text;
BEGIN
  FOREACH tbl IN ARRAY ARRAY['liaison_projects','liaison_sub_projects','liaison_authorities','liaison_authority_contacts','liaison_types',
    'liaison_process_templates','liaison_template_stages','liaison_cases','liaison_case_stages','liaison_tasks','liaison_task_comments','liaison_task_audit_logs']
  LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', tbl);
    EXECUTE format('REVOKE ALL ON public.%I FROM anon, authenticated', tbl);
  END LOOP;
END $$;

-- 9. Starting masters: authorities, liaison types and the MTNL lease process (from the
--    "Process Flow – Leasing MTNL Premises at SVP Nagar" note, 06 Dec 2026). Projects are
--    created by the team in Masters.
INSERT INTO public.liaison_authorities (name, authority_type, parent_body) VALUES
  ('MTNL Corporate', 'Central PSU', 'MTNL'),
  ('MTNL Mumbai unit', 'Central PSU', 'MTNL'),
  ('MHADA Mumbai Board', 'State authority', 'MHADA'),
  ('MCGM', 'Municipal', 'MCGM'),
  ('MCGM Fire Brigade', 'Municipal', 'MCGM'),
  ('Mumbai Police', 'Police', NULL),
  ('Sub-Registrar', 'Registration', 'IGR Maharashtra')
ON CONFLICT DO NOTHING;

INSERT INTO public.liaison_types (name, category, default_authority_id)
SELECT v.name, v.category, a.id
FROM (VALUES ('Lease of PSU premises (non-tender)', 'Lease or allotment', 'MTNL Corporate'),
             ('Fire NOC', 'NOC', 'MCGM Fire Brigade'),
             ('Building permission', 'Permission', 'MCGM'),
             ('Utility connection', 'Utility', NULL)) AS v(name, category, auth)
LEFT JOIN public.liaison_authorities a ON a.name = v.auth AND a.is_deleted = false
WHERE NOT EXISTS (SELECT 1 FROM public.liaison_types t WHERE lower(t.name) = lower(v.name) AND t.is_deleted = false);

DO $$
DECLARE t_id UUID; type_id UUID;
BEGIN
  SELECT id INTO type_id FROM public.liaison_types WHERE name = 'Lease of PSU premises (non-tender)' AND is_deleted = false LIMIT 1;
  IF NOT EXISTS (SELECT 1 FROM public.liaison_process_templates WHERE name = 'MTNL lease via MHADA') THEN
    INSERT INTO public.liaison_process_templates (liaison_type_id, name, description)
    VALUES (type_id, 'MTNL lease via MHADA', 'Applicant to MHADA to MTNL; allotment on a non-tender basis; registered Leave and Licence Agreement')
    RETURNING id INTO t_id;
    INSERT INTO public.liaison_template_stages (template_id, seq, name, responsible_party, authority_id, default_days, is_milestone, needs_approval)
    SELECT t_id, s.seq, s.name, s.party, a.id, s.days, s.ms, s.ap
    FROM (VALUES
      (1, 'Identify premises and first-round discussion with MTNL', 'Applicant', 'MTNL Corporate', 1, false, false),
      (2, 'Submit request letter to MHADA', 'Applicant', 'MHADA Mumbai Board', 2, false, false),
      (3, 'MHADA recommends and forwards to MTNL', 'MHADA', 'MHADA Mumbai Board', 4, false, false),
      (4, 'MTNL places proposal before competent authority', 'MTNL', 'MTNL Corporate', 3, false, false),
      (5, 'Joint inspection and measurement', 'MTNL + Applicant', 'MTNL Mumbai unit', 2, false, false),
      (6, 'Rent and security deposit fixation', 'MTNL', 'MTNL Corporate', 3, false, false),
      (7, 'Non-tender allotment approved; allotment letter issued', 'MTNL', 'MTNL Corporate', 4, true, false),
      (8, 'Acceptance of allotment terms', 'Applicant', NULL, 1, false, true),
      (9, 'Pay security deposit and advance rent', 'Applicant', NULL, 2, false, true),
      (10, 'Draft and vet the Leave and Licence Agreement', 'MTNL + Applicant', 'MTNL Corporate', 4, false, false),
      (11, 'Execution, stamp duty and registration', 'Applicant', 'Sub-Registrar', 2, false, true),
      (12, 'Police intimation (licensee)', 'Applicant', 'Mumbai Police', 1, false, false),
      (13, 'Joint handover with inventory and meter readings', 'MTNL + Applicant', 'MTNL Mumbai unit', 2, false, false),
      (14, 'Utilities and fit-out', 'Applicant', NULL, 4, false, false),
      (15, 'Site office operational', 'Applicant', NULL, 1, true, false)
    ) AS s(seq, name, party, auth, days, ms, ap)
    LEFT JOIN public.liaison_authorities a ON a.name = s.auth AND a.is_deleted = false;
  END IF;
END $$;
