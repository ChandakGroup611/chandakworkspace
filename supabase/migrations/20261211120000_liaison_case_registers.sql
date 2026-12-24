-- Liaison Tracker: case registers.
-- Letters in and out (with inward/outward numbers), documents per stage, payments in ₹,
-- and visits / calls / meetings with authorities. Every row belongs to a case; a stage is optional.
-- Same pattern as the module migration: RLS on, no client policies, server actions use the service role.
-- Safe to run more than once.

-- 1. Correspondence register
CREATE TABLE IF NOT EXISTS public.liaison_letters (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  case_id UUID NOT NULL REFERENCES public.liaison_cases(id),
  stage_id UUID REFERENCES public.liaison_case_stages(id),
  direction TEXT NOT NULL CHECK (direction IN ('Inward', 'Outward')),
  ref_no TEXT,
  letter_date DATE NOT NULL,
  subject TEXT NOT NULL,
  party TEXT,
  authority_id UUID REFERENCES public.liaison_authorities(id),
  mode TEXT NOT NULL DEFAULT 'By hand' CHECK (mode IN ('By hand', 'Post', 'Courier', 'Email', 'Portal')),
  reply_due DATE,
  status TEXT NOT NULL DEFAULT 'Open' CHECK (status IN ('Open', 'Replied', 'Closed')),
  file_link TEXT,
  remarks TEXT,
  is_deleted BOOLEAN NOT NULL DEFAULT false,
  created_by UUID REFERENCES public.user_master(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS liaison_letters_case_idx ON public.liaison_letters (case_id, letter_date DESC) WHERE is_deleted = false;

-- 2. Documents checklist
CREATE TABLE IF NOT EXISTS public.liaison_case_documents (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  case_id UUID NOT NULL REFERENCES public.liaison_cases(id),
  stage_id UUID REFERENCES public.liaison_case_stages(id),
  name TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'Needed' CHECK (status IN ('Needed', 'Collected', 'Submitted', 'Accepted', 'Returned')),
  needed_by DATE,
  owner_id UUID REFERENCES public.user_master(id),
  file_link TEXT,
  remarks TEXT,
  is_deleted BOOLEAN NOT NULL DEFAULT false,
  created_by UUID REFERENCES public.user_master(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS liaison_case_documents_case_idx ON public.liaison_case_documents (case_id) WHERE is_deleted = false;

-- 3. Payments (amounts in rupees)
CREATE TABLE IF NOT EXISTS public.liaison_payments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  case_id UUID NOT NULL REFERENCES public.liaison_cases(id),
  stage_id UUID REFERENCES public.liaison_case_stages(id),
  purpose TEXT NOT NULL,
  payee TEXT,
  amount NUMERIC(14, 2) NOT NULL CHECK (amount >= 0),
  status TEXT NOT NULL DEFAULT 'Planned' CHECK (status IN ('Planned', 'Paid', 'Refunded')),
  due_date DATE,
  paid_on DATE,
  mode TEXT CHECK (mode IS NULL OR mode IN ('NEFT/RTGS', 'Cheque', 'Demand draft', 'UPI', 'Online portal', 'Cash')),
  reference_no TEXT,
  receipt_no TEXT,
  remarks TEXT,
  is_deleted BOOLEAN NOT NULL DEFAULT false,
  created_by UUID REFERENCES public.user_master(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT liaison_payments_paid_needs_date CHECK (status <> 'Paid' OR paid_on IS NOT NULL)
);
CREATE INDEX IF NOT EXISTS liaison_payments_case_idx ON public.liaison_payments (case_id) WHERE is_deleted = false;

-- 4. Visits, calls and meetings
CREATE TABLE IF NOT EXISTS public.liaison_followups (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  case_id UUID NOT NULL REFERENCES public.liaison_cases(id),
  stage_id UUID REFERENCES public.liaison_case_stages(id),
  task_id UUID REFERENCES public.liaison_tasks(id),
  kind TEXT NOT NULL DEFAULT 'Visit' CHECK (kind IN ('Visit', 'Call', 'Meeting', 'Email')),
  held_on DATE NOT NULL,
  met_with TEXT,
  contact_id UUID REFERENCES public.liaison_authority_contacts(id),
  outcome TEXT NOT NULL,
  next_action TEXT,
  next_date DATE,
  is_deleted BOOLEAN NOT NULL DEFAULT false,
  created_by UUID REFERENCES public.user_master(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS liaison_followups_case_idx ON public.liaison_followups (case_id, held_on DESC) WHERE is_deleted = false;

-- 5. RLS: enabled, no policies (service-role server actions only)
DO $$
DECLARE tbl text;
BEGIN
  FOREACH tbl IN ARRAY ARRAY['liaison_letters', 'liaison_case_documents', 'liaison_payments', 'liaison_followups']
  LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', tbl);
    EXECUTE format('REVOKE ALL ON public.%I FROM anon, authenticated', tbl);
  END LOOP;
END $$;
