-- ============================================================================
-- Migration: 20261202120000_audit_lens_phase2.sql
-- Description: Complete Supabase persistence for Phase 2 Chandak Audit Lens
--              entities (KRA extensions, RERA compliance, Form-3 simulations,
--              Contractor RA bills, Material reconciliations, Anomalies,
--              Real Estate sub-ledgers, Universal Scope items & Framework data).
-- ============================================================================

-- 1. Extend audit_kra_entries for full UserKRARecord persistence
ALTER TABLE public.audit_kra_entries
  ADD COLUMN IF NOT EXISTS uploaded_document_name text,
  ADD COLUMN IF NOT EXISTS ocr_confidence_score numeric(5,2),
  ADD COLUMN IF NOT EXISTS kras jsonb NOT NULL DEFAULT '[]'::jsonb;

-- 2. RERA Compliance Records & Form-3 CA Certificate Simulations
CREATE TABLE IF NOT EXISTS public.audit_rera_records (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  project_id text NOT NULL,
  quarter text NOT NULL,
  total_collections_cr numeric(14,2) NOT NULL DEFAULT 0,
  designated_account_deposit_cr numeric(14,2) NOT NULL DEFAULT 0,
  deposit_percent numeric(5,2) NOT NULL DEFAULT 70.00,
  architect_cert_date date,
  engineer_cert_date date,
  ca_cert_date date,
  status text NOT NULL DEFAULT 'UNDER_AUDIT',
  remarks text DEFAULT '',
  updated_by uuid REFERENCES public.user_master(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.audit_form3_simulations (
  project_id text PRIMARY KEY,
  project_name text NOT NULL,
  rera_registration_number text DEFAULT '',
  as_of_quarter text NOT NULL,
  ca_compliance_status text NOT NULL DEFAULT 'CERTIFIED_CLEAR',
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  updated_by uuid REFERENCES public.user_master(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- 3. Contractor RA Bills & Material Reconciliations
CREATE TABLE IF NOT EXISTS public.audit_contractor_bills (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  bill_number text NOT NULL UNIQUE,
  project_id text NOT NULL,
  contractor_name text NOT NULL,
  work_order_ref text DEFAULT '',
  package_category text NOT NULL DEFAULT 'CIVIL_STRUCTURE',
  bill_date date,
  gross_amount_inr numeric(15,2) NOT NULL DEFAULT 0,
  net_payable_inr numeric(15,2) NOT NULL DEFAULT 0,
  audit_conclusion text NOT NULL DEFAULT 'UNDER_AUDIT_QUERY',
  debit_note_issued_inr numeric(15,2) DEFAULT 0,
  debit_note_ref text,
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_by uuid REFERENCES public.user_master(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.audit_material_reconciliations (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  project_id text NOT NULL,
  material_type text NOT NULL,
  structural_element text NOT NULL,
  variance_percent numeric(6,2) NOT NULL DEFAULT 0,
  financial_exposure_inr numeric(15,2) NOT NULL DEFAULT 0,
  audit_status text NOT NULL DEFAULT 'PASS_WITHIN_TOLERANCE',
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  updated_by uuid REFERENCES public.user_master(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- 4. Continuous Analytics & Fraud Telemetry
CREATE TABLE IF NOT EXISTS public.audit_anomalies (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  rule_code text NOT NULL,
  category text NOT NULL,
  severity text NOT NULL DEFAULT 'HIGH',
  title text NOT NULL,
  department_id text,
  project_id text,
  entity_name text NOT NULL DEFAULT '',
  anomaly_score numeric(5,2) NOT NULL DEFAULT 50,
  status text NOT NULL DEFAULT 'DETECTED',
  amount_exposure_inr numeric(15,2) DEFAULT 0,
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  updated_by uuid REFERENCES public.user_master(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- 5. Real Estate Domain Sub-Ledgers (Land/JDA, Sales, Handover, CTC, Taxes, Labor HSE, Milestones, Leases)
CREATE TABLE IF NOT EXISTS public.audit_real_estate_subledgers (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  domain_type text NOT NULL CHECK (
    domain_type IN (
      'LAND_JDA',
      'SALES_INTEGRITY',
      'HANDOVER_CAM',
      'COST_TO_COMPLETE',
      'REAL_ESTATE_TAX',
      'LABOR_HSE',
      'MILESTONE_DEMAND',
      'COMMERCIAL_LEASE'
    )
  ),
  project_id text,
  department_id text,
  ref_code text,
  title text,
  risk_rating text DEFAULT 'MEDIUM',
  status text DEFAULT 'OPEN',
  exposure_inr numeric(15,2) DEFAULT 0,
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_by uuid REFERENCES public.user_master(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- 6. Universal Audit Scope Checkpoints (FY Department Audit Scope Engine)
CREATE TABLE IF NOT EXISTS public.audit_scope_items (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  department_id text NOT NULL,
  department_name text NOT NULL,
  item_number integer NOT NULL DEFAULT 1,
  category text NOT NULL DEFAULT 'OPERATIONAL_AUDIT',
  checkpoint_title text NOT NULL,
  risk_level text NOT NULL DEFAULT 'MEDIUM',
  audit_status text NOT NULL DEFAULT 'PENDING_TESTING',
  financial_exposure_inr numeric(15,2) DEFAULT 0,
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_by uuid REFERENCES public.user_master(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- 7. Unified Framework & Consolidated Draft Report Records (RBAP, RACM, KAM, RCA, FY_DRAFT_REPORT)
CREATE TABLE IF NOT EXISTS public.audit_framework_records (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  framework_type text NOT NULL CHECK (
    framework_type IN (
      'RBAP_SCHEDULE',
      'RACM_MATRIX',
      'COMMITTEE_KAM',
      'ROOT_CAUSE',
      'FY_DRAFT_REPORT'
    )
  ),
  department_id text,
  project_id text,
  title text NOT NULL,
  status text NOT NULL DEFAULT 'ACTIVE',
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  updated_by uuid REFERENCES public.user_master(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_audit_rera_proj ON public.audit_rera_records(project_id);
CREATE INDEX IF NOT EXISTS idx_audit_bills_proj ON public.audit_contractor_bills(project_id);
CREATE INDEX IF NOT EXISTS idx_audit_mat_proj ON public.audit_material_reconciliations(project_id);
CREATE INDEX IF NOT EXISTS idx_audit_subledger_domain_proj ON public.audit_real_estate_subledgers(domain_type, project_id);
CREATE INDEX IF NOT EXISTS idx_audit_scope_dept ON public.audit_scope_items(department_id);
CREATE INDEX IF NOT EXISTS idx_audit_framework_type ON public.audit_framework_records(framework_type);

-- Enable RLS and authenticated SELECT policy matching Phase 1 governance
DO $$
DECLARE
  tbl text;
  tbls text[] := ARRAY[
    'audit_rera_records',
    'audit_form3_simulations',
    'audit_contractor_bills',
    'audit_material_reconciliations',
    'audit_anomalies',
    'audit_real_estate_subledgers',
    'audit_scope_items',
    'audit_framework_records'
  ];
BEGIN
  FOREACH tbl IN ARRAY tbls LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', tbl);
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = tbl AND policyname = 'Authenticated read ' || tbl) THEN
      EXECUTE format('CREATE POLICY %I ON public.%I FOR SELECT TO authenticated USING (true)', 'Authenticated read ' || tbl, tbl);
    END IF;
  END LOOP;
END $$;
