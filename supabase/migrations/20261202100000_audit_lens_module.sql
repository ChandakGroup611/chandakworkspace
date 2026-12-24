-- ============================================================================
-- Migration: 20261202100000_audit_lens_module.sql
-- Description: Register Chandak Audit Lens (AUDIT_LENS) module, RBAC roles,
--              live persistence tables (audit_*), and Supabase Storage buckets.
-- ============================================================================

-- 1. Register AUDIT_LENS in modules_master
INSERT INTO public.modules_master (code, name, description, icon, route_path, display_order, is_active)
VALUES (
    'AUDIT_LENS',
    'Chandak Audit Lens',
    'Internal audit universe, RBAP planning, engagements, fieldwork, evidence vault, findings, CAPA, MahaRERA & real estate audits',
    'ShieldCheck',
    '/audit',
    7,
    true
)
ON CONFLICT (code) DO UPDATE SET
    name = EXCLUDED.name,
    description = EXCLUDED.description,
    icon = EXCLUDED.icon,
    route_path = EXCLUDED.route_path,
    display_order = EXCLUDED.display_order,
    is_active = true;

-- 2. Seed Module Roles for AUDIT_LENS
INSERT INTO public.module_roles (module_code, role_code, name, description, permissions, is_system)
VALUES
(
    'AUDIT_LENS',
    'AUDIT_ADMIN',
    'Chief Audit Executive / Audit Admin',
    'Full administrative control over audit plans, fieldwork, findings, CAPA, final report sign-off, MahaRERA compliance, and Audit RBAC.',
    ARRAY[
        'AUDIT_VIEW',
        'AUDIT_PLAN_MANAGE',
        'AUDIT_ENGAGEMENTS_MANAGE',
        'AUDIT_FIELDWORK',
        'AUDIT_EVIDENCE_UPLOAD',
        'AUDIT_FINDINGS_MANAGE',
        'AUDIT_CAPA_MANAGE',
        'AUDIT_CAPA_RESPOND',
        'AUDIT_REPORT_APPROVE',
        'AUDIT_REAL_ESTATE',
        'AUDIT_RERA_VIEW',
        'AUDIT_SOP_MANAGE',
        'AUDIT_KRA_MANAGE',
        'AUDIT_SETTINGS'
    ],
    false
),
(
    'AUDIT_LENS',
    'AUDIT_LEAD',
    'Audit Manager / Lead Auditor',
    'Manage audit plans, engagements, sampling, testing workpapers, findings, CAPA verification, SOPs, and draft reports.',
    ARRAY[
        'AUDIT_VIEW',
        'AUDIT_PLAN_MANAGE',
        'AUDIT_ENGAGEMENTS_MANAGE',
        'AUDIT_FIELDWORK',
        'AUDIT_EVIDENCE_UPLOAD',
        'AUDIT_FINDINGS_MANAGE',
        'AUDIT_CAPA_MANAGE',
        'AUDIT_CAPA_RESPOND',
        'AUDIT_REAL_ESTATE',
        'AUDIT_RERA_VIEW',
        'AUDIT_SOP_MANAGE',
        'AUDIT_KRA_MANAGE'
    ],
    false
),
(
    'AUDIT_LENS',
    'STANDARD',
    'Internal Auditor',
    'Execute audit workpapers, sampling, evidence reviews, real estate audit checks, and draft findings.',
    ARRAY[
        'AUDIT_VIEW',
        'AUDIT_FIELDWORK',
        'AUDIT_EVIDENCE_UPLOAD',
        'AUDIT_FINDINGS_MANAGE',
        'AUDIT_CAPA_RESPOND',
        'AUDIT_REAL_ESTATE',
        'AUDIT_RERA_VIEW'
    ],
    true
),
(
    'AUDIT_LENS',
    'AUDITEE',
    'Department Head / Process Owner',
    'Scoped access to assigned department or project engagements, upload requested evidence, submit management responses and CAPA updates.',
    ARRAY[
        'AUDIT_VIEW',
        'AUDIT_EVIDENCE_UPLOAD',
        'AUDIT_CAPA_RESPOND',
        'AUDIT_RERA_VIEW'
    ],
    false
),
(
    'AUDIT_LENS',
    'VIEWER',
    'Executive / Audit Committee Viewer',
    'Read-only visibility into executive audit cockpit, published reports, MahaRERA escrow health, and scoped findings.',
    ARRAY[
        'AUDIT_VIEW',
        'AUDIT_RERA_VIEW'
    ],
    false
)
ON CONFLICT (module_code, role_code) DO UPDATE SET
    name = EXCLUDED.name,
    description = EXCLUDED.description,
    permissions = EXCLUDED.permissions,
    is_system = EXCLUDED.is_system;

-- 3. Grant active SUPER_ADMIN users AUDIT_ADMIN entitlement so module appears in switcher
INSERT INTO public.user_module_access (user_id, module_code, role_code, scope, is_default)
SELECT
    um.id,
    'AUDIT_LENS',
    'AUDIT_ADMIN',
    '{"type": "all"}'::jsonb,
    false
FROM public.user_master um
JOIN public.roles r ON r.id = um.role_id
WHERE um.is_deleted = false
  AND um.is_active = true
  AND upper(r.code) IN ('SUPER_ADMIN', 'ROLE_SUPER_ADMIN')
ON CONFLICT (user_id, module_code, dashboard_key) DO NOTHING;

-- 4. Core Live Tables for Chandak Audit Lens
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

CREATE TABLE IF NOT EXISTS public.audit_projects (
    id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
    code text NOT NULL UNIQUE,
    name text NOT NULL,
    location text,
    entity_name text DEFAULT 'Chandak Group',
    rera_number text,
    project_value_cr numeric(12,2) NOT NULL DEFAULT 0,
    status text NOT NULL DEFAULT 'CONSTRUCTION',
    launch_year integer DEFAULT 2026,
    risk_rating text NOT NULL DEFAULT 'MEDIUM',
    rera_account_status text DEFAULT 'COMPLIANT',
    form1_certified boolean DEFAULT false,
    form2_certified boolean DEFAULT false,
    form3_certified boolean DEFAULT false,
    last_rera_filing_quarter text,
    escrow_deposit_percent numeric(5,2) DEFAULT 70.00,
    source_project_id text,
    is_deleted boolean NOT NULL DEFAULT false,
    created_by uuid REFERENCES public.user_master(id) ON DELETE SET NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.audit_sop_documents (
    id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
    code text NOT NULL UNIQUE,
    title text NOT NULL,
    department_id text,
    department_name text,
    version text NOT NULL DEFAULT 'v1.0',
    status text NOT NULL DEFAULT 'ACTIVE',
    effective_date date,
    expiry_date date,
    owner_name text,
    approver_name text,
    file_name text,
    file_url text,
    storage_path text,
    file_size_bytes bigint DEFAULT 0,
    ocr_processed boolean DEFAULT false,
    confidence_score numeric(5,2) DEFAULT 95.00,
    tags text[] DEFAULT '{}',
    summary text,
    last_revised_by text,
    metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
    created_by uuid REFERENCES public.user_master(id) ON DELETE SET NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.audit_sop_clauses (
    id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
    sop_id text NOT NULL REFERENCES public.audit_sop_documents(id) ON DELETE CASCADE,
    clause_number text NOT NULL,
    title text NOT NULL,
    content text NOT NULL,
    classification text DEFAULT 'CONTROL_POINT',
    responsible_role text,
    execution_frequency text DEFAULT 'EVENT_DRIVEN',
    risk_rating text DEFAULT 'MEDIUM',
    mandatory_requirement boolean DEFAULT false,
    delegation_of_authority text,
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.audit_kra_entries (
    id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
    department_id text,
    department_name text,
    user_id uuid REFERENCES public.user_master(id) ON DELETE SET NULL,
    user_name text,
    user_role text,
    financial_year text NOT NULL DEFAULT 'FY 2026-27',
    kra_code text,
    title text NOT NULL,
    category text DEFAULT 'OPERATIONAL_EXECUTION',
    weightage_percent numeric(5,2) DEFAULT 10.00,
    target_metric text,
    audit_testing_focus text,
    delegation_limit_inr numeric(15,2),
    linked_controls jsonb NOT NULL DEFAULT '[]'::jsonb,
    linked_sop_clauses jsonb NOT NULL DEFAULT '[]'::jsonb,
    finalized_scope jsonb NOT NULL DEFAULT '[]'::jsonb,
    auditor_assigned text,
    status text NOT NULL DEFAULT 'SCOPE_FINALIZED',
    created_by uuid REFERENCES public.user_master(id) ON DELETE SET NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.audit_controls (
    id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
    code text NOT NULL UNIQUE,
    title text NOT NULL,
    department_id text,
    process_id text,
    sub_process_name text,
    objective text,
    description text,
    control_type text DEFAULT 'PREVENTIVE',
    control_nature text DEFAULT 'MANUAL',
    frequency text DEFAULT 'MONTHLY',
    is_key_control boolean DEFAULT false,
    control_owner text,
    required_evidence_text text,
    linked_sop_clause_ids jsonb NOT NULL DEFAULT '[]'::jsonb,
    inherent_risk text DEFAULT 'HIGH',
    residual_risk text DEFAULT 'MEDIUM',
    test_procedure text,
    last_tested_date date,
    historical_effectiveness text DEFAULT 'NOT_TESTED',
    created_by uuid REFERENCES public.user_master(id) ON DELETE SET NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.audit_plans (
    id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
    engagement_code text NOT NULL UNIQUE,
    title text NOT NULL,
    department_id text,
    department_name text,
    project_id text,
    project_name text,
    financial_year text DEFAULT 'FY2026-27',
    quarter text DEFAULT 'Q3',
    current_stage text NOT NULL DEFAULT 'PLANNING',
    stage_progress_percent integer NOT NULL DEFAULT 15,
    status text NOT NULL DEFAULT 'PLANNED',
    risk_score numeric(5,2) DEFAULT 50.00,
    overall_risk_rating text DEFAULT 'HIGH',
    lead_auditor_id uuid REFERENCES public.user_master(id) ON DELETE SET NULL,
    lead_auditor text NOT NULL,
    audit_manager text,
    head_approver text,
    audit_period text NOT NULL DEFAULT 'FY 2026-27',
    planned_start_date date,
    planned_end_date date,
    actual_end_date date,
    materiality_threshold_cr numeric(10,2) DEFAULT 0.50,
    objectives jsonb NOT NULL DEFAULT '[]'::jsonb,
    scope jsonb NOT NULL DEFAULT '[]'::jsonb,
    scope_exclusions jsonb NOT NULL DEFAULT '[]'::jsonb,
    ai_suggested_scope boolean DEFAULT false,
    ai_scoping_rationale text,
    metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
    created_by uuid REFERENCES public.user_master(id) ON DELETE SET NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.audit_checklist_items (
    id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
    audit_plan_id text NOT NULL REFERENCES public.audit_plans(id) ON DELETE CASCADE,
    control_id text,
    department_id text,
    project_id text,
    unique_ref_number text NOT NULL,
    sop_reference text,
    transaction_date date,
    party_name text,
    amount_inr numeric(15,2) DEFAULT 0,
    audit_objective text NOT NULL,
    audit_question text NOT NULL,
    risk_level text NOT NULL DEFAULT 'MEDIUM',
    testing_procedure text NOT NULL,
    expected_result text,
    actual_result text,
    required_evidence_description text,
    sample_size integer DEFAULT 1,
    sampling_method text DEFAULT 'RANDOM',
    execution_result text NOT NULL DEFAULT 'NOT_TESTED',
    auditor_observation text,
    tested_sample_ids jsonb NOT NULL DEFAULT '[]'::jsonb,
    evidence_file_ref text,
    tested_by uuid REFERENCES public.user_master(id) ON DELETE SET NULL,
    tested_by_name text,
    tested_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.audit_findings (
    id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
    finding_code text NOT NULL UNIQUE,
    audit_plan_id text REFERENCES public.audit_plans(id) ON DELETE SET NULL,
    checklist_item_id text REFERENCES public.audit_checklist_items(id) ON DELETE SET NULL,
    department_id text,
    department_name text,
    project_id text,
    project_name text,
    title text NOT NULL,
    risk_rating text NOT NULL DEFAULT 'HIGH',
    criteria text DEFAULT '',
    condition text DEFAULT '',
    cause text DEFAULT '',
    consequence text DEFAULT '',
    corrective_action text DEFAULT '',
    affected_population_text text DEFAULT '',
    sample_exceptions_count integer DEFAULT 1,
    financial_exposure_inr numeric(15,2) DEFAULT 0,
    exposure_category text,
    linked_sop_clause_id text,
    linked_control_id text,
    management_response text,
    management_response_by text,
    management_response_date date,
    action_owner_name text,
    action_owner_email text,
    target_closure_date date,
    finding_status text NOT NULL DEFAULT 'DRAFT',
    reviewed_by_lead text,
    is_ai_generated_proposal boolean DEFAULT false,
    ai_similarity_checked boolean DEFAULT true,
    metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
    created_by uuid REFERENCES public.user_master(id) ON DELETE SET NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.audit_corrective_actions (
    id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
    action_code text NOT NULL UNIQUE,
    finding_id text REFERENCES public.audit_findings(id) ON DELETE CASCADE,
    audit_plan_id text REFERENCES public.audit_plans(id) ON DELETE SET NULL,
    finding_title text,
    department_id text,
    project_id text,
    description text NOT NULL,
    assigned_owner text NOT NULL,
    assigned_owner_email text,
    auditor_reviewer text,
    priority text NOT NULL DEFAULT 'MEDIUM',
    target_date date,
    status text NOT NULL DEFAULT 'OPEN',
    progress_percent integer NOT NULL DEFAULT 0,
    remediation_evidence_file text,
    remediation_evidence_url text,
    validation_test_performed text,
    validation_conclusion text,
    validated_by text,
    validated_at date,
    escalation_level text DEFAULT 'NONE',
    created_by uuid REFERENCES public.user_master(id) ON DELETE SET NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.audit_evidence_vault (
    id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
    request_code text NOT NULL UNIQUE,
    audit_plan_id text REFERENCES public.audit_plans(id) ON DELETE SET NULL,
    checklist_item_id text REFERENCES public.audit_checklist_items(id) ON DELETE SET NULL,
    control_id text,
    department_id text,
    project_id text,
    title text NOT NULL,
    description text,
    requested_by text,
    assigned_owner text,
    assigned_owner_email text,
    due_date date,
    status text NOT NULL DEFAULT 'REQUESTED',
    urgency text DEFAULT 'NORMAL',
    file_name text,
    file_url text,
    storage_path text,
    file_size_bytes bigint DEFAULT 0,
    mime_type text,
    sha256_hash text,
    uploaded_by uuid REFERENCES public.user_master(id) ON DELETE SET NULL,
    uploaded_by_name text,
    submitted_at timestamptz,
    audit_review_notes text,
    is_tamper_verified boolean DEFAULT true,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.audit_reports (
    id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
    report_number text NOT NULL UNIQUE,
    audit_plan_id text REFERENCES public.audit_plans(id) ON DELETE SET NULL,
    department_id text,
    project_id text,
    title text NOT NULL,
    version_number text NOT NULL DEFAULT 'v1.0-DRAFT',
    classification text DEFAULT 'STRICTLY_CONFIDENTIAL',
    overall_opinion text DEFAULT 'SATISFACTORY',
    report_status text NOT NULL DEFAULT 'DRAFT',
    executive_summary text,
    report_data jsonb NOT NULL DEFAULT '{}'::jsonb,
    reviewer_comments jsonb NOT NULL DEFAULT '[]'::jsonb,
    approval_stamp jsonb,
    signed_by_head text,
    issued_date date,
    is_locked_final boolean NOT NULL DEFAULT false,
    created_by uuid REFERENCES public.user_master(id) ON DELETE SET NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.audit_trail_logs (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    actor_id text NOT NULL,
    actor_name text NOT NULL,
    actor_role text NOT NULL,
    action text NOT NULL,
    entity_type text NOT NULL,
    entity_id text NOT NULL,
    entity_title text,
    previous_value text,
    new_value text,
    previous_state jsonb,
    new_state jsonb,
    ip_address text,
    sha256_signature text,
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.audit_rbac_policies (
    role_code text PRIMARY KEY,
    role_name text NOT NULL,
    mask_pan_aadhaar boolean NOT NULL DEFAULT true,
    view_payroll boolean NOT NULL DEFAULT false,
    approve_scope boolean NOT NULL DEFAULT false,
    override_doa boolean NOT NULL DEFAULT false,
    sign_final_report boolean NOT NULL DEFAULT false,
    trigger_adhoc boolean NOT NULL DEFAULT false,
    export_raw_workpapers boolean NOT NULL DEFAULT false,
    updated_by uuid REFERENCES public.user_master(id) ON DELETE SET NULL,
    updated_at timestamptz NOT NULL DEFAULT now()
);

-- Seed default field-level policies matching module_roles
INSERT INTO public.audit_rbac_policies (role_code, role_name, mask_pan_aadhaar, view_payroll, approve_scope, override_doa, sign_final_report, trigger_adhoc, export_raw_workpapers)
VALUES
('AUDIT_ADMIN', 'Chief Audit Executive / Audit Admin', false, true, true, true, true, true, true),
('AUDIT_LEAD', 'Audit Manager / Lead Auditor', false, true, true, false, false, true, true),
('STANDARD', 'Internal Auditor', true, false, false, false, false, false, true),
('AUDITEE', 'Department Head / Process Owner', true, false, false, false, false, false, false),
('VIEWER', 'Executive / Audit Committee Viewer', true, false, false, false, false, false, false)
ON CONFLICT (role_code) DO NOTHING;

-- Indexes for department/project scope queries
CREATE INDEX IF NOT EXISTS idx_audit_plans_dept_proj ON public.audit_plans(department_id, project_id);
CREATE INDEX IF NOT EXISTS idx_audit_findings_dept_proj ON public.audit_findings(department_id, project_id);
CREATE INDEX IF NOT EXISTS idx_audit_capa_dept_proj ON public.audit_corrective_actions(department_id, project_id);
CREATE INDEX IF NOT EXISTS idx_audit_evidence_dept_proj ON public.audit_evidence_vault(department_id, project_id);
CREATE INDEX IF NOT EXISTS idx_audit_sop_dept ON public.audit_sop_documents(department_id);
CREATE INDEX IF NOT EXISTS idx_audit_trail_created_at ON public.audit_trail_logs(created_at DESC);

-- Enable RLS across all Audit Lens tables
ALTER TABLE public.audit_projects ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_sop_documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_sop_clauses ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_kra_entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_controls ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_plans ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_checklist_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_findings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_corrective_actions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_evidence_vault ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_reports ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_trail_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_rbac_policies ENABLE ROW LEVEL SECURITY;

-- Service-role server actions enforce module-wise RBAC + dept/project scope.
-- Authenticated SELECT policies allow read access when queried with user session;
-- mutations are routed exclusively through authenticated server actions using supabaseAdmin + can().
DO $$
DECLARE
    tbl text;
    tbls text[] := ARRAY[
        'audit_projects',
        'audit_sop_documents',
        'audit_sop_clauses',
        'audit_kra_entries',
        'audit_controls',
        'audit_plans',
        'audit_checklist_items',
        'audit_findings',
        'audit_corrective_actions',
        'audit_evidence_vault',
        'audit_reports',
        'audit_trail_logs',
        'audit_rbac_policies'
    ];
BEGIN
    FOREACH tbl IN ARRAY tbls LOOP
        IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = tbl AND policyname = 'Authenticated read ' || tbl) THEN
            EXECUTE format('CREATE POLICY %I ON public.%I FOR SELECT TO authenticated USING (true)', 'Authenticated read ' || tbl, tbl);
        END IF;
    END LOOP;
END $$;

-- 5. Storage Buckets Setup (Supabase Storage)
INSERT INTO storage.buckets (id, name, public)
VALUES
    ('sop-originals', 'sop-originals', false),
    ('evidence-vault', 'evidence-vault', false),
    ('audit-reports', 'audit-reports', false)
ON CONFLICT (id) DO NOTHING;
