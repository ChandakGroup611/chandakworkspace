-- =============================================================================
-- Wave 4 Enterprise SaaS & Multi-Tenant Foundation Migration
-- 1. Create `public.tenants` with deterministic primary organization row
--    ('00000000-0000-0000-0000-000000000001') so existing data remains intact.
-- 2. Add `tenant_id` FK columns + indexes to core entity tables with safe
--    default referencing the primary tenant (zero-downtime backward compat).
-- 3. Create `public.current_tenant_id()` helper and strict RLS policies.
-- 4. Create `tenant_outbound_webhooks`, `tenant_webhook_deliveries`, and
--    `scim_tokens` tables with strict tenant-scoped RLS.
-- =============================================================================

-- 1. Organization / Tenant Registry
CREATE TABLE IF NOT EXISTS public.tenants (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    slug TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    brand_name TEXT NOT NULL DEFAULT 'Chandak Workspace',
    primary_domain TEXT NOT NULL DEFAULT 'chandakgroup.tech',
    site_url TEXT NOT NULL DEFAULT 'https://chandakgroup.tech',
    support_email TEXT NOT NULL DEFAULT 'notifications@chandakgroup.tech',
    timezone TEXT NOT NULL DEFAULT 'Asia/Kolkata',
    locale TEXT NOT NULL DEFAULT 'en-IN',
    currency TEXT NOT NULL DEFAULT 'INR',
    allowed_domains JSONB NOT NULL DEFAULT '["chandakgroup.tech"]'::jsonb,
    features JSONB NOT NULL DEFAULT '{}'::jsonb,
    is_active BOOLEAN NOT NULL DEFAULT true,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

INSERT INTO public.tenants (
    id,
    slug,
    name,
    brand_name,
    primary_domain,
    site_url,
    support_email,
    timezone,
    locale,
    currency,
    allowed_domains,
    features,
    is_active
)
VALUES (
    '00000000-0000-0000-0000-000000000001'::uuid,
    'chandak-group',
    'Chandak Group',
    'Chandak Workspace',
    'chandakgroup.tech',
    'https://chandakgroup.tech',
    'notifications@chandakgroup.tech',
    'Asia/Kolkata',
    'en-IN',
    'INR',
    '["chandakgroup.tech"]'::jsonb,
    '{"scim_enabled": true, "webhooks_enabled": true, "openapi_enabled": true}'::jsonb,
    true
)
ON CONFLICT (id) DO NOTHING;

-- 2. Add nullable -> backfilled -> NOT NULL DEFAULT primary tenant_id across core tables
DO $$
DECLARE
    v_tbl TEXT;
    v_tables TEXT[] := ARRAY[
        'user_master',
        'roles',
        'departments',
        'workspaces',
        'dmac_projects',
        'vehicles',
        'software_amc',
        'budget_projects',
        'audit_projects',
        'meet_meetings'
    ];
BEGIN
    FOREACH v_tbl IN ARRAY v_tables LOOP
        IF EXISTS (
            SELECT 1 FROM information_schema.tables
            WHERE table_schema = 'public' AND table_name = v_tbl
        ) THEN
            EXECUTE format(
                'ALTER TABLE public.%I ADD COLUMN IF NOT EXISTS tenant_id UUID NOT NULL DEFAULT ''00000000-0000-0000-0000-000000000001''::uuid',
                v_tbl
            );
            EXECUTE format(
                'UPDATE public.%I SET tenant_id = ''00000000-0000-0000-0000-000000000001''::uuid WHERE tenant_id IS NULL',
                v_tbl
            );
            IF NOT EXISTS (
                SELECT 1
                FROM pg_constraint
                WHERE conrelid = format('public.%I', v_tbl)::regclass
                  AND conname = format('fk_%s_tenant_id', v_tbl)
            ) THEN
                EXECUTE format(
                    'ALTER TABLE public.%I ADD CONSTRAINT %I FOREIGN KEY (tenant_id) REFERENCES public.tenants(id) ON DELETE RESTRICT',
                    v_tbl,
                    format('fk_%s_tenant_id', v_tbl)
                );
            END IF;
            EXECUTE format(
                'CREATE INDEX IF NOT EXISTS %I ON public.%I(tenant_id)',
                format('idx_%s_tenant_id', v_tbl),
                v_tbl
            );
        END IF;
    END LOOP;
END $$;

-- 3. Tenant Context SQL Helper
CREATE OR REPLACE FUNCTION public.current_tenant_id()
RETURNS UUID
LANGUAGE sql
SECURITY DEFINER
STABLE
SET search_path = public
AS $$
    SELECT COALESCE(
        (SELECT um.tenant_id FROM public.user_master um WHERE um.id = auth.uid() LIMIT 1),
        '00000000-0000-0000-0000-000000000001'::uuid
    );
$$;

REVOKE ALL ON FUNCTION public.current_tenant_id() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.current_tenant_id() TO authenticated;

-- 4. Enterprise Outbound Webhooks & SCIM 2.0 Tokens
CREATE TABLE IF NOT EXISTS public.tenant_outbound_webhooks (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL DEFAULT '00000000-0000-0000-0000-000000000001'::uuid REFERENCES public.tenants(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    target_url TEXT NOT NULL,
    signing_secret_encrypted TEXT NOT NULL,
    event_types TEXT[] NOT NULL DEFAULT '{}',
    is_active BOOLEAN NOT NULL DEFAULT true,
    created_by UUID REFERENCES public.user_master(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_tenant_outbound_webhooks_tenant
    ON public.tenant_outbound_webhooks(tenant_id, is_active);

CREATE TABLE IF NOT EXISTS public.tenant_webhook_deliveries (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL DEFAULT '00000000-0000-0000-0000-000000000001'::uuid REFERENCES public.tenants(id) ON DELETE CASCADE,
    webhook_id UUID NOT NULL REFERENCES public.tenant_outbound_webhooks(id) ON DELETE CASCADE,
    event_type TEXT NOT NULL,
    event_id UUID,
    payload JSONB NOT NULL DEFAULT '{}'::jsonb,
    status TEXT NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'DELIVERED', 'FAILED')),
    response_status INTEGER,
    response_body TEXT,
    attempt_count INTEGER NOT NULL DEFAULT 0,
    delivered_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_tenant_webhook_deliveries_webhook
    ON public.tenant_webhook_deliveries(webhook_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.scim_tokens (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL DEFAULT '00000000-0000-0000-0000-000000000001'::uuid REFERENCES public.tenants(id) ON DELETE CASCADE,
    label TEXT NOT NULL,
    token_prefix TEXT NOT NULL,
    token_hash TEXT NOT NULL UNIQUE,
    is_active BOOLEAN NOT NULL DEFAULT true,
    last_used_at TIMESTAMPTZ,
    created_by UUID REFERENCES public.user_master(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    revoked_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_scim_tokens_tenant
    ON public.scim_tokens(tenant_id, is_active);

-- 5. Strict Tenant-Scoped RLS Policies
ALTER TABLE public.tenants ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tenant_outbound_webhooks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tenant_webhook_deliveries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.scim_tokens ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS tenants_read_own ON public.tenants;
CREATE POLICY tenants_read_own
    ON public.tenants FOR SELECT TO authenticated
    USING (id = public.current_tenant_id() AND is_active = true);

DROP POLICY IF EXISTS tenants_admin_update ON public.tenants;
CREATE POLICY tenants_admin_update
    ON public.tenants FOR UPDATE TO authenticated
    USING (id = public.current_tenant_id() AND public.is_super_admin())
    WITH CHECK (id = public.current_tenant_id() AND public.is_super_admin());

DROP POLICY IF EXISTS tenant_webhooks_admin_all ON public.tenant_outbound_webhooks;
CREATE POLICY tenant_webhooks_admin_all
    ON public.tenant_outbound_webhooks FOR ALL TO authenticated
    USING (tenant_id = public.current_tenant_id() AND public.is_super_admin())
    WITH CHECK (tenant_id = public.current_tenant_id() AND public.is_super_admin());

DROP POLICY IF EXISTS tenant_webhook_deliveries_admin_read ON public.tenant_webhook_deliveries;
CREATE POLICY tenant_webhook_deliveries_admin_read
    ON public.tenant_webhook_deliveries FOR SELECT TO authenticated
    USING (tenant_id = public.current_tenant_id() AND public.is_super_admin());

DROP POLICY IF EXISTS scim_tokens_admin_all ON public.scim_tokens;
CREATE POLICY scim_tokens_admin_all
    ON public.scim_tokens FOR ALL TO authenticated
    USING (tenant_id = public.current_tenant_id() AND public.is_super_admin())
    WITH CHECK (tenant_id = public.current_tenant_id() AND public.is_super_admin());
