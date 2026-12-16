-- ============================================================================
-- Migration: 20261216170000_audit_lens_phase1_auto_audit.sql
-- Description: Phase 1 — Switch on Auto Audit for all 30 Audit Engine rules.
--   1. Allow 'HOURLY' frequency on audit_control_tests.
--   2. Idempotently seed 1 audit_controls row (CTL-AUTO-<RULE_KEY>) and
--      1 APPROVED hourly audit_control_tests row per rule (30 total).
-- ============================================================================

-- 1. Relax frequency CHECK to include HOURLY
DO $$
DECLARE
  c RECORD;
BEGIN
  FOR c IN
    SELECT conname
    FROM pg_constraint
    WHERE conrelid = 'public.audit_control_tests'::regclass
      AND contype = 'c'
      AND pg_get_constraintdef(oid) ILIKE '%frequency%'
  LOOP
    EXECUTE format('ALTER TABLE public.audit_control_tests DROP CONSTRAINT IF EXISTS %I', c.conname);
  END LOOP;
END $$;

ALTER TABLE public.audit_control_tests
  DROP CONSTRAINT IF EXISTS audit_control_tests_frequency_check;

ALTER TABLE public.audit_control_tests
  ADD CONSTRAINT audit_control_tests_frequency_check
  CHECK (frequency IN ('HOURLY', 'DAILY', 'WEEKLY', 'MONTHLY', 'QUARTERLY'));

-- 2a. Seed all 30 deterministic rules into audit_controls (idempotent)
WITH rules(rule_key, source, title, description) AS (
  VALUES
    ('PAY_NO_BANK_CLEARANCE', 'IN4', 'Paid Bills Without Cleared Bank Payment', 'Paid expense bills (status 10/70/89, paid > 0) with zero cleared Finance_Part_Payment_Details rows (status 85; status 6 excluded).'),
    ('DUP_VENDOR_INVOICE', 'IN4', 'Duplicate Vendor Invoice Numbers', 'Same vendor + normalized invoice number + FY appearing on more than one valid expense bill.'),
    ('DUE_BEFORE_INVOICE', 'IN4', 'Payment Due Date Missing or Before Invoice Date', 'Valid expense bills where payment_due_date is blank or earlier than invoice_date.'),
    ('BILLED_ABOVE_WO', 'IN4', 'Billed Gross Exceeds Work Order Gross', 'Approved work orders where cumulative valid billed gross exceeds WO gross value (incl. GST) beyond tolerance.'),
    ('BILLED_WITHOUT_BUDGET', 'IN4', 'Expense Billed Without Approved Budget', 'Company × expense sub type heads with approved bills in period but zero approved budget (draft amendments excluded).'),
    ('OVER_BUDGET_HEAD', 'IN4', 'Expense Head Billed Over Approved Budget', 'Company × expense sub type heads where billed gross exceeds approved budget + tolerance (₹1).'),
    ('TDS_NOT_DEDUCTED', 'IN4', 'TDS Not Deducted Above Threshold', 'Approved non-bank-charge vendor bills at or above threshold (₹30,000) with zero TDS tax line in EXPENSE_TAX_DETAILS.'),
    ('ADVANCE_OVER_ADJUSTED', 'IN4', 'Advance Recovery Exceeds Advance Paid', 'Vendor advances where cumulative recovery in EXPENSE_REQUEST_PAYMENT_ADVANCE_RECOVERY exceeds payable advance.'),
    ('STALE_APPROVED_UNPAID', 'IN4', 'Stale Approved Unpaid Expense Bills', 'Approved or partially paid bills with open outstanding balance aged past threshold days.'),
    ('DOA_APPROVAL_LIMIT', 'IN4', 'Approver Exceeded DoA Value Slab', 'Expense bills approved in EXPENSE_APPROVAL_AUDIT above the approver''s Staffing.ENTITY_WORK_FLOW limit or without an approval role.'),
    ('SOD_CREATE_AND_APPROVE', 'IN4', 'Segregation of Duties: Creator Same as Approver', 'Valid expense bills where EXPENSE_APPROVAL_AUDIT STATUS=3 ACTED_BY equals the bill creator USER_ID/EmployeeId.'),
    ('INACTIVE_WITH_ACCESS', 'IN4', 'Inactive / Locked Users Retaining ERP Roles', 'Inactive or locked HR.TBLEMPLOYEEPROFILE users still flagged as ApplicationUser, holding app roles, or logging in.'),
    ('DORMANT_PRIVILEGED', 'IN4', 'Dormant Privileged ERP Accounts', 'Active privileged/multi-role users who have never logged in or have had no session for >= dormant_days.'),
    ('RERA_PAYEE_NOT_ALLOWED', 'IN4', 'RERA 70% Escrow Payee Type Violation', 'Cleared payments from RERA 70% designated bank accounts to vendor types outside allowed project construction/land categories.'),
    ('RERA_OTHER_PROJECT', 'IN4', 'Cross-Project RERA Escrow Diversion', 'Cleared RERA designated account disbursements whose header ProjectId differs from the RERA bank account''s assigned project.'),
    ('RERA_ACCOUNT_LARGE_OR_ROUND', 'IN4', 'RERA Large or Round-Sum Disbursements', 'Cleared RERA bank account withdrawals >= large_inr (₹25L) or exact multiples of ₹1,00,000.'),
    ('CTC_PAID_ABOVE_CERTIFIED', 'IN4', 'Contractor RA Payments Above Certified Net', 'Engineering RA certificates where cleared Finance_Part_Payment_Details exceed certified payable/net amount.'),
    ('CTC_PAID_ABOVE_WO', 'IN4', 'Engineering WO Cumulative Payments Above WO Value', 'Engineering Work Orders where cumulative cleared RA + advance payments exceed WO gross/order value.'),
    ('CTC_PAYMENT_NO_CERT', 'IN4', 'Engineering Payment Without Valid Certificate', 'Cleared Engg RA or Advance bank payments missing CertificateId or linked to a cancelled certificate.'),
    ('LEASE_PAYMENT_CHECKS', 'IN4', 'Commercial Leasing Owner & Brokerage Payout Checks', 'BI Rental owner/agent payouts with missing TDS above ₹50,000, net > payable, or payouts on cancelled records.'),
    ('PAID_BEFORE_BILL', 'IN4', 'Bank Payment Cleared Before Bill Date', 'Non-advance cleared bank payments whose Voucher/Processed date is strictly earlier than BillDate.'),
    ('PAID_ABOVE_PAYABLE', 'IN4', 'Bank Payment Input Exceeds Line Payable Amount', 'Cleared Finance_Part_Payment_Details rows where InputAmount exceeds PayableAmount beyond tolerance.'),
    ('DUPLICATE_PAYMENT', 'IN4', 'Duplicate Cleared Bank Disbursements', 'Multiple cleared bank payment rows for the same company + vendor + normalized bill number + rounded amount.'),
    ('CHEQUE_NOT_SIGNED_OFF', 'IN4', 'High-Value Payment Missing Cheque Sign-Off', 'Cleared/processed payments >= min_amount_inr flagged IsChequeSignoff = 0.'),
    ('PAYMENT_STATUS_REVERSAL', 'IN4', 'Un-Cleared / Reversed / Dishonored Bank Payments', 'Non-cancelled payment lines remaining un-cleared past pending_days or in dishonored/reversed statuses.'),
    ('SF_CANCEL_NO_REFUND', 'SFDC', 'Cancelled Bookings With Unrefunded Collections', 'Cancelled / cancellation-in-progress bookings with customer collections > ₹1,000 not marked refunded beyond pending_days.'),
    ('SF_IN4_VALUE_MISMATCH', 'IN4+SFDC', 'Salesforce vs IN4 Customer Collection Variance', 'Bookings where Total_Overall_Collection__c differs from Total_Amount_Received_IN4__c beyond tolerance.'),
    ('SF_DISHONOURED_REPEAT', 'SFDC', 'Repeat / High-Value Dishonored Customer Receipts', 'Bookings with >= min_bounces dishonored receipts or a single bounced receipt >= single_bounce_inr.'),
    ('SF_CP_TAG_MISMATCH', 'SFDC', 'Channel Partner Missing or Changed From Enquiry', 'Active bookings missing Booking__c.Channel_Partner1__c when Opportunity had a partner, or tagged to a different CP.'),
    ('SF_BOOKED_NOT_REGISTERED', 'SFDC', 'Collected >=10% Without Agreement Registration', 'Active bookings with >= min_collection_pct collected and aged >= max_days_to_register without Registration_Date__c.')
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
  'Automated continuous control seeded for Phase 1 rule ' || r.rule_key || ' (' || r.source || ').',
  'DETECTIVE',
  'AUTOMATED',
  'HOURLY',
  true,
  'HIGH',
  'MEDIUM'
FROM rules r
ON CONFLICT (code) DO NOTHING;

-- 2b. Seed 1 APPROVED hourly audit_control_tests row per seeded control (idempotent)
WITH rules(rule_key, source) AS (
  VALUES
    ('PAY_NO_BANK_CLEARANCE', 'IN4'),
    ('DUP_VENDOR_INVOICE', 'IN4'),
    ('DUE_BEFORE_INVOICE', 'IN4'),
    ('BILLED_ABOVE_WO', 'IN4'),
    ('BILLED_WITHOUT_BUDGET', 'IN4'),
    ('OVER_BUDGET_HEAD', 'IN4'),
    ('TDS_NOT_DEDUCTED', 'IN4'),
    ('ADVANCE_OVER_ADJUSTED', 'IN4'),
    ('STALE_APPROVED_UNPAID', 'IN4'),
    ('DOA_APPROVAL_LIMIT', 'IN4'),
    ('SOD_CREATE_AND_APPROVE', 'IN4'),
    ('INACTIVE_WITH_ACCESS', 'IN4'),
    ('DORMANT_PRIVILEGED', 'IN4'),
    ('RERA_PAYEE_NOT_ALLOWED', 'IN4'),
    ('RERA_OTHER_PROJECT', 'IN4'),
    ('RERA_ACCOUNT_LARGE_OR_ROUND', 'IN4'),
    ('CTC_PAID_ABOVE_CERTIFIED', 'IN4'),
    ('CTC_PAID_ABOVE_WO', 'IN4'),
    ('CTC_PAYMENT_NO_CERT', 'IN4'),
    ('LEASE_PAYMENT_CHECKS', 'IN4'),
    ('PAID_BEFORE_BILL', 'IN4'),
    ('PAID_ABOVE_PAYABLE', 'IN4'),
    ('DUPLICATE_PAYMENT', 'IN4'),
    ('CHEQUE_NOT_SIGNED_OFF', 'IN4'),
    ('PAYMENT_STATUS_REVERSAL', 'IN4'),
    ('SF_CANCEL_NO_REFUND', 'SFDC'),
    ('SF_IN4_VALUE_MISMATCH', 'IN4+SFDC'),
    ('SF_DISHONOURED_REPEAT', 'SFDC'),
    ('SF_CP_TAG_MISMATCH', 'SFDC'),
    ('SF_BOOKED_NOT_REGISTERED', 'SFDC')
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
  'Phase 1 System Seed',
  now(),
  now()
FROM rules r
JOIN public.audit_controls c ON c.code = ('CTL-AUTO-' || r.rule_key)
WHERE NOT EXISTS (
  SELECT 1
  FROM public.audit_control_tests t
  WHERE t.rule_key = r.rule_key
    AND t.project_id IS NULL
    AND t.department_id IS NULL
);
