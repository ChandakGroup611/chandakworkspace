-- ============================================================================
-- Migration: 20261217110000_audit_lens_phase4_anomalies.sql
-- Description: Phase 4 — Continuous Assurance Statistical Anomaly Checks.
--   Idempotently seeds 3 audit_controls rows (CTL-AUTO-OUTLIER_VENDOR_PAYMENT,
--   CTL-AUTO-NEW_VENDOR_LARGE_FIRST_PAY, CTL-AUTO-WEEKEND_HOLIDAY_POSTING) and
--   3 APPROVED hourly audit_control_tests rows (bringing total seeded rules
--   from 30 to 33).
-- ============================================================================

WITH anomaly_rules(rule_key, source, title, description) AS (
  VALUES
    (
      'OUTLIER_VENDOR_PAYMENT',
      'IN4',
      'Statistical Outlier Payment Per Vendor',
      'Cleared/processed bank payments exceeding a vendor''s leave-one-out historical mean by >= 2.5 standard deviations.'
    ),
    (
      'NEW_VENDOR_LARGE_FIRST_PAY',
      'IN4',
      'New Vendor With Large First Payment',
      'Vendors with zero prior history in trailing lookback receiving a first-day disbursement >= threshold.'
    ),
    (
      'WEEKEND_HOLIDAY_POSTING',
      'IN4',
      'Weekend or Holiday Bank Payment Posting',
      'Processed/cleared bank payments recorded on Saturday, Sunday, or gazetted holidays above minimum amount.'
    )
)
INSERT INTO public.audit_controls (
  code,
  title,
  objective,
  description,
  control_type,
  control_nature,
  frequency,
  is_key_control,
  inherent_risk,
  residual_risk
)
SELECT
  'CTL-AUTO-' || r.rule_key,
  r.title,
  r.description,
  'Phase 4 statistical anomaly control seeded for ' || r.rule_key || ' (' || r.source || ').',
  'DETECTIVE',
  'AUTOMATED',
  'HOURLY',
  true,
  'HIGH',
  'MEDIUM'
FROM anomaly_rules r
ON CONFLICT (code) DO NOTHING;

WITH anomaly_rules(rule_key, source) AS (
  VALUES
    ('OUTLIER_VENDOR_PAYMENT', 'IN4'),
    ('NEW_VENDOR_LARGE_FIRST_PAY', 'IN4'),
    ('WEEKEND_HOLIDAY_POSTING', 'IN4')
)
INSERT INTO public.audit_control_tests (
  control_id,
  rule_key,
  params,
  source,
  frequency,
  lookback,
  status,
  version,
  approved_by_name,
  approved_at,
  next_run_at
)
SELECT
  c.id,
  r.rule_key,
  '{}'::jsonb,
  r.source,
  'HOURLY',
  'FY_TO_DATE',
  'APPROVED',
  1,
  'Phase 4 System Seed',
  now(),
  now()
FROM anomaly_rules r
JOIN public.audit_controls c ON c.code = ('CTL-AUTO-' || r.rule_key)
WHERE NOT EXISTS (
  SELECT 1
  FROM public.audit_control_tests t
  WHERE t.rule_key = r.rule_key
    AND t.project_id IS NULL
    AND t.department_id IS NULL
);
