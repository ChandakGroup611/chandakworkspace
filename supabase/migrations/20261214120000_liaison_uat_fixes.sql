-- ============================================================================
-- Migration: 20261214120000_liaison_uat_fixes.sql
-- Liaison Tracker fixes from the UAT run of 14 Dec 2026:
--   1. Module settings: approval mandatory (yes/no), email alerts, weekly off days, holidays.
--   2. Template planning: fixed start day per stage (parallel stages) and unscheduled stages;
--      MTNL template re-planned to the approved timeline (07 Dec 2026 to 05 Jan 2027) and
--      given steps 16 and 17 of the process note.
--   3. Template documents and risks, copied into a case when it is opened.
--   4. Case risk register; GST and TDS rates on payments.
--   5. Files for letters and documents (private storage bucket "liaison-files").
--   6. One insert-only audit log for cases, stages, registers, templates and settings.
--   7. Repeating tasks: link from a done task to the next one.
-- Additive only. Same access model as the module: RLS on, no client policies, server
-- actions use the service role. Safe to run more than once.
-- ============================================================================

-- 1. Settings (one row)
CREATE TABLE IF NOT EXISTS public.liaison_settings (
  id INT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  approval_mandatory BOOLEAN NOT NULL DEFAULT false,
  email_alerts BOOLEAN NOT NULL DEFAULT false,
  weekly_off INT[] NOT NULL DEFAULT '{0}',
  holidays DATE[] NOT NULL DEFAULT '{}',
  updated_by UUID REFERENCES public.user_master(id),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
INSERT INTO public.liaison_settings (id, holidays)
VALUES (1, '{2026-12-25,2027-01-26}')
ON CONFLICT (id) DO NOTHING;

-- 2. Template planning
ALTER TABLE public.liaison_template_stages ADD COLUMN IF NOT EXISTS start_offset_days INT CHECK (start_offset_days IS NULL OR start_offset_days >= 0);
ALTER TABLE public.liaison_template_stages ADD COLUMN IF NOT EXISTS unscheduled BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE public.liaison_process_templates ADD COLUMN IF NOT EXISTS is_deleted BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE public.liaison_process_templates ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT now();

-- 3. Template documents and risks
CREATE TABLE IF NOT EXISTS public.liaison_template_documents (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  template_id UUID NOT NULL REFERENCES public.liaison_process_templates(id) ON DELETE CASCADE,
  seq INT NOT NULL,
  name TEXT NOT NULL,
  party TEXT,
  stage_seq INT
);
CREATE INDEX IF NOT EXISTS liaison_template_documents_tpl_idx ON public.liaison_template_documents (template_id, seq);

CREATE TABLE IF NOT EXISTS public.liaison_template_risks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  template_id UUID NOT NULL REFERENCES public.liaison_process_templates(id) ON DELETE CASCADE,
  seq INT NOT NULL,
  risk TEXT NOT NULL,
  mitigation TEXT,
  impact TEXT NOT NULL DEFAULT 'Medium' CHECK (impact IN ('High', 'Medium', 'Low'))
);
CREATE INDEX IF NOT EXISTS liaison_template_risks_tpl_idx ON public.liaison_template_risks (template_id, seq);

-- 4. Case risks; GST and TDS on payments
CREATE TABLE IF NOT EXISTS public.liaison_case_risks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  case_id UUID NOT NULL REFERENCES public.liaison_cases(id),
  stage_id UUID REFERENCES public.liaison_case_stages(id),
  risk TEXT NOT NULL,
  impact TEXT NOT NULL DEFAULT 'Medium' CHECK (impact IN ('High', 'Medium', 'Low')),
  likelihood TEXT NOT NULL DEFAULT 'Medium' CHECK (likelihood IN ('High', 'Medium', 'Low')),
  mitigation TEXT,
  owner_id UUID REFERENCES public.user_master(id),
  status TEXT NOT NULL DEFAULT 'Open' CHECK (status IN ('Open', 'Watching', 'Closed')),
  is_deleted BOOLEAN NOT NULL DEFAULT false,
  created_by UUID REFERENCES public.user_master(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS liaison_case_risks_case_idx ON public.liaison_case_risks (case_id) WHERE is_deleted = false;

ALTER TABLE public.liaison_payments ADD COLUMN IF NOT EXISTS gst_rate NUMERIC(5, 2) CHECK (gst_rate IS NULL OR (gst_rate >= 0 AND gst_rate <= 100));
ALTER TABLE public.liaison_payments ADD COLUMN IF NOT EXISTS tds_rate NUMERIC(5, 2) CHECK (tds_rate IS NULL OR (tds_rate >= 0 AND tds_rate <= 100));

-- 5. Files for letters and documents
CREATE TABLE IF NOT EXISTS public.liaison_files (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  case_id UUID NOT NULL REFERENCES public.liaison_cases(id),
  entity_type TEXT NOT NULL CHECK (entity_type IN ('letters', 'documents')),
  entity_id UUID NOT NULL,
  file_name TEXT NOT NULL,
  mime_type TEXT,
  size_bytes BIGINT,
  storage_path TEXT NOT NULL,
  is_deleted BOOLEAN NOT NULL DEFAULT false,
  uploaded_by UUID REFERENCES public.user_master(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS liaison_files_entity_idx ON public.liaison_files (entity_type, entity_id) WHERE is_deleted = false;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'storage' AND table_name = 'buckets') THEN
    INSERT INTO storage.buckets (id, name, public, file_size_limit)
    VALUES ('liaison-files', 'liaison-files', false, 26214400)
    ON CONFLICT (id) DO NOTHING;
  END IF;
END $$;

-- 6. Audit log for everything that is not a task
CREATE TABLE IF NOT EXISTS public.liaison_audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  entity_type TEXT NOT NULL,
  entity_id UUID,
  case_id UUID,
  action TEXT NOT NULL,
  field_label TEXT NOT NULL DEFAULT '',
  old_display TEXT,
  new_display TEXT,
  reason TEXT,
  actor_id UUID,
  actor_name TEXT,
  actor_role TEXT,
  ip_address TEXT,
  user_agent TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS liaison_audit_case_idx ON public.liaison_audit_logs (case_id, created_at DESC);
CREATE INDEX IF NOT EXISTS liaison_audit_entity_idx ON public.liaison_audit_logs (entity_type, entity_id, created_at DESC);

CREATE OR REPLACE FUNCTION public.liaison_audit_immutable()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'liaison_audit_logs is append-only';
END $$;
DROP TRIGGER IF EXISTS liaison_audit_no_change ON public.liaison_audit_logs;
CREATE TRIGGER liaison_audit_no_change BEFORE UPDATE OR DELETE ON public.liaison_audit_logs
  FOR EACH ROW EXECUTE FUNCTION public.liaison_audit_immutable();

-- 7. Repeating tasks
ALTER TABLE public.liaison_tasks ADD COLUMN IF NOT EXISTS next_task_id UUID REFERENCES public.liaison_tasks(id);

-- 8. RLS: enabled, no policies (service-role server actions only)
DO $$
DECLARE tbl text;
BEGIN
  FOREACH tbl IN ARRAY ARRAY['liaison_settings', 'liaison_template_documents', 'liaison_template_risks', 'liaison_case_risks', 'liaison_files', 'liaison_audit_logs']
  LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', tbl);
    EXECUTE format('REVOKE ALL ON public.%I FROM anon, authenticated', tbl);
  END LOOP;
END $$;

-- 9. MTNL template: the approved timeline (start day counted from the case start, in calendar
--    days, as in "Timeline Chart – Leasing MTNL Premises at SVP Nagar"), plus steps 16 and 17.
DO $$
DECLARE t_id UUID;
BEGIN
  SELECT id INTO t_id FROM public.liaison_process_templates WHERE name = 'MTNL lease via MHADA' LIMIT 1;
  IF t_id IS NULL THEN RETURN; END IF;

  UPDATE public.liaison_template_stages ts
  SET start_offset_days = v.off, default_days = v.days
  FROM (VALUES (1, 0, 1), (2, 0, 2), (3, 2, 4), (4, 7, 3), (5, 8, 2), (6, 10, 3), (7, 14, 4), (8, 19, 1),
               (9, 21, 2), (10, 19, 4), (11, 23, 2), (12, 24, 1), (13, 25, 2), (14, 26, 4), (15, 29, 1)) AS v(seq, off, days)
  WHERE ts.template_id = t_id AND ts.seq = v.seq;

  INSERT INTO public.liaison_template_stages (template_id, seq, name, responsible_party, default_days, unscheduled)
  VALUES (t_id, 16, 'Occupation and compliance (rent with TDS, insurance, records)', 'Applicant', 1, true),
         (t_id, 17, 'Renewal or exit at lease end', 'Applicant', 1, true)
  ON CONFLICT (template_id, seq) DO NOTHING;

  IF NOT EXISTS (SELECT 1 FROM public.liaison_template_documents WHERE template_id = t_id) THEN
    INSERT INTO public.liaison_template_documents (template_id, seq, name, party, stage_seq) VALUES
      (t_id, 1, 'Request letter to MHADA on letterhead, signed by the Director or authorised signatory', 'Applicant', 2),
      (t_id, 2, 'Draft forwarding letter for MHADA to send to MTNL', 'Applicant', 2),
      (t_id, 3, 'C&DA appointment letter for the SVP Nagar cluster redevelopment', 'Applicant', 2),
      (t_id, 4, 'Certificate of Incorporation, MoA and AoA', 'Applicant', 2),
      (t_id, 5, 'Board resolution authorising the signatory to apply, sign and register', 'Applicant', 2),
      (t_id, 6, 'Company PAN, GST registration and TAN', 'Applicant', 2),
      (t_id, 7, 'KYC of the signatory: PAN, Aadhaar, photographs', 'Applicant', 2),
      (t_id, 8, 'Location sketch and photographs of the MTNL premises', 'Applicant', 2),
      (t_id, 9, 'Cancelled cheque or bank details for deposit refunds', 'Applicant', 9),
      (t_id, 10, 'MHADA forwarding letter to MTNL recommending non-tender allotment', 'MHADA', 3),
      (t_id, 11, 'Copy of the project approval or C&DA appointment, if MTNL asks', 'MHADA', 3),
      (t_id, 12, 'MHADA permission letter for the applicant''s use, only if MTNL allots in MHADA''s name', 'MHADA', 7),
      (t_id, 13, 'Proof of title or lease of the building, and confirmation that MTNL can license it', 'MTNL', 4),
      (t_id, 14, 'Competent authority approval for allotment on a non-tender basis', 'MTNL', 7),
      (t_id, 15, 'Joint inspection and measurement note', 'MTNL', 5),
      (t_id, 16, 'Allotment or offer letter with rent, deposit, term and escalation', 'MTNL', 7),
      (t_id, 17, 'Draft agreement, building permission details and property tax status', 'MTNL', 10),
      (t_id, 18, 'Authority letter for the MTNL officer who will sign the agreement', 'MTNL', 11),
      (t_id, 19, 'Handover note with inventory and meter readings', 'MTNL', 13);
  END IF;

  IF NOT EXISTS (SELECT 1 FROM public.liaison_template_risks WHERE template_id = t_id) THEN
    INSERT INTO public.liaison_template_risks (template_id, seq, risk, mitigation, impact) VALUES
      (t_id, 1, 'MTNL policy still requires a tender', 'MHADA''s letter states the public purpose and that it comes from a State Government housing authority; ask MTNL Corporate which provision allows non-tender allotment; keep a backup site in SVP Nagar', 'High'),
      (t_id, 2, 'MTNL allots in MHADA''s name, not the applicant''s', 'Get a permission letter from MHADA for the applicant''s use, or ask MTNL to name the applicant as allottee', 'Medium'),
      (t_id, 3, 'Building is earmarked for sale or monetisation', 'Ask in writing whether the premises are in the monetisation list; add a clause for advance notice and deposit refund if MTNL sells', 'High'),
      (t_id, 4, 'Approval stalls between MHADA and MTNL', 'Follow up at both offices with the outward and file numbers; ask the MTNL officer who met us to support the proposal', 'Medium'),
      (t_id, 5, 'Lock-in or early-exit penalties outlast project needs', 'Negotiate a short lock-in and an exit right on notice', 'Low'),
      (t_id, 6, 'Poor condition or repair liabilities', 'Record defects in the joint inspection note; agree in writing who pays for repairs before handover', 'Medium'),
      (t_id, 7, 'Disputes over deposit refund at exit', 'Keep handover photos, the inventory and meter readings; state the refund terms in the agreement', 'Low');
  END IF;
END $$;
