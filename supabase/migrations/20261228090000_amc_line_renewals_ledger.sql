-- AMC & subscriptions: per-line renewals, renewal rules, co-term and a payments/advances ledger.
-- Additive only: nothing is dropped or renamed, and existing rows keep their values.

-- 1. Contract: co-term and renewal rules
ALTER TABLE public.software_amc
  ADD COLUMN IF NOT EXISTS co_term boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS renewal_rules jsonb NOT NULL DEFAULT '{}'::jsonb;

COMMENT ON COLUMN public.software_amc.co_term IS 'All lines share one renewal date (the contract expiry). Lines added mid-term are pro-rated to it.';
COMMENT ON COLUMN public.software_amc.renewal_rules IS 'reminder_days int[], notice_days int, price_uplift_pct numeric, needs_approval boolean, approver_id uuid';

-- 2. Renewals: which line, how many seats, and the decision
ALTER TABLE public.amc_renewals
  ADD COLUMN IF NOT EXISTS line_item_id text,
  ADD COLUMN IF NOT EXISTS line_item_name text,
  ADD COLUMN IF NOT EXISTS seats integer,
  ADD COLUMN IF NOT EXISTS decision text NOT NULL DEFAULT 'RENEW',
  ADD COLUMN IF NOT EXISTS is_auto boolean NOT NULL DEFAULT false;

DO $$ BEGIN
  ALTER TABLE public.amc_renewals ADD CONSTRAINT amc_renewals_decision_chk CHECK (decision IN ('RENEW', 'CANCEL'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE INDEX IF NOT EXISTS idx_amc_renewals_amc_line ON public.amc_renewals (amc_id, line_item_id);

-- 3. Invoices become the ledger: advance, invoice, payment, credit note
ALTER TABLE public.amc_invoices
  ADD COLUMN IF NOT EXISTS entry_kind text NOT NULL DEFAULT 'INVOICE',
  ADD COLUMN IF NOT EXISTS line_item_id text,
  ADD COLUMN IF NOT EXISTS paid_by uuid REFERENCES public.user_master(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS payment_method text,
  ADD COLUMN IF NOT EXISTS reference text,
  ADD COLUMN IF NOT EXISTS adjusts_entry_id uuid REFERENCES public.amc_invoices(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS entry_date date;

DO $$ BEGIN
  ALTER TABLE public.amc_invoices ADD CONSTRAINT amc_invoices_entry_kind_chk CHECK (entry_kind IN ('ADVANCE', 'INVOICE', 'PAYMENT', 'CREDIT_NOTE'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE INDEX IF NOT EXISTS idx_amc_invoices_amc_kind ON public.amc_invoices (amc_id, entry_kind);
CREATE INDEX IF NOT EXISTS idx_amc_invoices_adjusts ON public.amc_invoices (adjusts_entry_id);

-- 3b. Renewal periods: add 2 and 3 years (existing names keep their meaning)
CREATE OR REPLACE FUNCTION public.calculate_next_expiry(current_expiry date, period_type text)
RETURNS date
LANGUAGE plpgsql
IMMUTABLE
AS $function$
BEGIN
  IF period_type = 'Yearly' THEN RETURN current_expiry + INTERVAL '1 year';
  ELSIF period_type = 'Half-Yearly' THEN RETURN current_expiry + INTERVAL '6 months';
  ELSIF period_type = 'Quarterly' THEN RETURN current_expiry + INTERVAL '3 months';
  ELSIF period_type = 'Monthly' THEN RETURN current_expiry + INTERVAL '1 month';
  ELSIF period_type = '2 Years' THEN RETURN current_expiry + INTERVAL '2 years';
  ELSIF period_type = '3 Years' THEN RETURN current_expiry + INTERVAL '3 years';
  ELSE RETURN current_expiry + INTERVAL '1 year';
  END IF;
END;
$function$;

-- 4. Renewal invoice carries the line, and a cancel decision raises no invoice
CREATE OR REPLACE FUNCTION public.auto_generate_renewal_invoices()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
BEGIN
  IF COALESCE(NEW.decision, 'RENEW') = 'RENEW' AND NEW.renewal_cost IS NOT NULL AND NEW.renewal_cost > 0 THEN
    INSERT INTO public.amc_invoices (
      amc_id, renewal_id, line_item_id, entry_kind, description, amount, due_date, entry_date, status, created_by
    ) VALUES (
      NEW.amc_id, NEW.id, NEW.line_item_id, 'INVOICE',
      'Renewal' || COALESCE(': ' || NEW.line_item_name, '') || COALESCE(' (PO: ' || NEW.po_number || ')', ''),
      NEW.renewal_cost, NEW.renewal_date, NEW.renewal_date, 'Pending', NEW.created_by
    );
  END IF;
  RETURN NEW;
END;
$function$;

-- 5. Contract expiry follows the latest renewed end date; cancel decisions are ignored
CREATE OR REPLACE FUNCTION public.sync_amc_renewals()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_amc_id uuid := COALESCE(NEW.amc_id, OLD.amc_id);
  v_latest_expiry date;
BEGIN
  IF v_amc_id IS NULL THEN
    RETURN NULL;
  END IF;

  SELECT MAX(new_expiry) INTO v_latest_expiry
  FROM public.amc_renewals
  WHERE amc_id = v_amc_id AND COALESCE(decision, 'RENEW') = 'RENEW';

  IF v_latest_expiry IS NOT NULL THEN
    UPDATE public.software_amc
    SET expiry_date = GREATEST(COALESCE(expiry_date, v_latest_expiry), v_latest_expiry)
    WHERE id = v_amc_id;
  END IF;

  RETURN NULL;
END;
$function$;

-- 6. Daily renewal job, per line.
--    Renews only lines marked autoRenew (or, for contracts without lines, contracts with auto_renewal on),
--    only when the end date fell within the last 7 days, so old lapsed records are never back-filled.
--    Owners get an in-app notice for every renewal and before each reminder day.
CREATE OR REPLACE FUNCTION public.auto_process_amc_renewals()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  rec RECORD;
  li JSONB;
  new_items JSONB;
  v_end DATE;
  v_new_end DATE;
  v_period TEXT;
  v_cost NUMERIC;
  v_uplift NUMERIC;
  v_owner UUID;
  v_reminders INT[];
  d INT;
BEGIN
  FOR rec IN
    SELECT id, software_name, expiry_date, assigned_to, renewal_period_type, solution_line_items, cost,
           auto_renewal, renewal_rules, co_term, contract_type
    FROM public.software_amc
    WHERE COALESCE(is_deleted, false) = false AND status = 'Active'
  LOOP
    v_uplift := COALESCE((rec.renewal_rules->>'price_uplift_pct')::NUMERIC, 0);
    SELECT COALESCE(array_agg(x::INT), ARRAY[30, 7]) INTO v_reminders
      FROM jsonb_array_elements_text(COALESCE(rec.renewal_rules->'reminder_days', '[]'::jsonb)) x;

    IF rec.solution_line_items IS NOT NULL AND jsonb_typeof(rec.solution_line_items) = 'array'
       AND jsonb_array_length(rec.solution_line_items) > 0 THEN
      new_items := '[]'::jsonb;
      FOR li IN SELECT * FROM jsonb_array_elements(rec.solution_line_items)
      LOOP
        v_end := NULLIF(COALESCE(li->>'endDate', li->>'expiryDate', li->>'customRenewalDate'), '')::DATE;
        v_period := COALESCE(NULLIF(li->>'renewalPeriodType', ''), rec.renewal_period_type, 'Yearly');
        v_owner := COALESCE(NULLIF(li->>'ownerId', '')::UUID, rec.assigned_to);

        IF v_end IS NOT NULL AND COALESCE((li->>'autoRenew')::BOOLEAN, false)
           AND COALESCE(li->>'lineStatus', 'Active') = 'Active'
           AND v_end <= CURRENT_DATE AND v_end > CURRENT_DATE - 7
           AND v_period NOT IN ('Custom', 'One time', 'Perpetual')
           AND NOT EXISTS (SELECT 1 FROM public.amc_renewals r
                           WHERE r.amc_id = rec.id AND r.line_item_id = li->>'id' AND r.previous_expiry = v_end) THEN
          v_new_end := public.calculate_next_expiry(v_end, v_period);
          v_cost := ROUND(COALESCE((li->>'netAmount')::NUMERIC, 0) * (1 + v_uplift / 100), 2);
          INSERT INTO public.amc_renewals (amc_id, line_item_id, line_item_name, seats, decision, is_auto,
                                           renewal_cost, previous_expiry, new_expiry, renewal_date, line_items_snapshot, notes, created_by)
          VALUES (rec.id, li->>'id', COALESCE(li->>'resolutionName', 'Line'), NULLIF(li->>'qty', '')::NUMERIC::INT, 'RENEW', true,
                  v_cost, v_end, v_new_end, CURRENT_DATE, jsonb_build_array(li),
                  'Renewed automatically for ' || v_period, v_owner);
          li := li || jsonb_build_object('startDate', (v_end + 1)::TEXT, 'endDate', v_new_end::TEXT, 'expiryDate', v_new_end::TEXT);
          IF v_owner IS NOT NULL THEN
            INSERT INTO public.notification_queue (recipient_id, target_user_id, entity_type, entity_id, module, action_type, actor, redirect_url, priority_level, payload)
            VALUES (v_owner, v_owner::TEXT, 'amc', rec.id::TEXT, 'amc', 'amc_line_renewed', 'System',
                    '/amc/' || CASE WHEN rec.contract_type = 'Subscription' THEN 'subscriptions' ELSE 'contracts' END || '/' || rec.id || '?tab=renewals', 'MEDIUM',
                    jsonb_build_object('title', 'Renewed: ' || COALESCE(li->>'resolutionName', rec.software_name),
                                       'message', rec.software_name || ' line renewed till ' || to_char(v_new_end, 'DD Mon YYYY') || '. Invoice raised for ₹' || v_cost));
          END IF;
        ELSIF v_end IS NOT NULL AND v_owner IS NOT NULL AND COALESCE(li->>'lineStatus', 'Active') = 'Active' THEN
          FOREACH d IN ARRAY v_reminders LOOP
            IF v_end - d = CURRENT_DATE THEN
              INSERT INTO public.notification_queue (recipient_id, target_user_id, entity_type, entity_id, module, action_type, actor, redirect_url, priority_level, payload)
              VALUES (v_owner, v_owner::TEXT, 'amc', rec.id::TEXT, 'amc', 'amc_renewal_due', 'System',
                      '/amc/' || CASE WHEN rec.contract_type = 'Subscription' THEN 'subscriptions' ELSE 'contracts' END || '/' || rec.id || '?tab=renewals',
                      CASE WHEN d <= 7 THEN 'HIGH' ELSE 'MEDIUM' END,
                      jsonb_build_object('title', 'Renewal in ' || d || ' days: ' || COALESCE(li->>'resolutionName', rec.software_name),
                                         'message', rec.software_name || ' ends on ' || to_char(v_end, 'DD Mon YYYY') || CASE WHEN COALESCE((li->>'autoRenew')::BOOLEAN, false) THEN '. It renews automatically.' ELSE '. Decide whether to renew.' END));
            END IF;
          END LOOP;
        END IF;
        new_items := new_items || jsonb_build_array(li);
      END LOOP;
      IF new_items IS DISTINCT FROM rec.solution_line_items THEN
        UPDATE public.software_amc SET solution_line_items = new_items WHERE id = rec.id;
      END IF;

    ELSIF rec.expiry_date IS NOT NULL THEN
      v_owner := rec.assigned_to;
      v_period := COALESCE(rec.renewal_period_type, 'Yearly');
      IF COALESCE(rec.auto_renewal, false)
         AND rec.expiry_date <= CURRENT_DATE AND rec.expiry_date > CURRENT_DATE - 7
         AND v_period NOT IN ('Custom', 'One time', 'Perpetual')
         AND NOT EXISTS (SELECT 1 FROM public.amc_renewals r WHERE r.amc_id = rec.id AND r.line_item_id IS NULL AND r.previous_expiry = rec.expiry_date) THEN
        v_new_end := public.calculate_next_expiry(rec.expiry_date, v_period);
        v_cost := ROUND(COALESCE(rec.cost, 0) * (1 + v_uplift / 100), 2);
        INSERT INTO public.amc_renewals (amc_id, decision, is_auto, renewal_cost, previous_expiry, new_expiry, renewal_date, notes, created_by)
        VALUES (rec.id, 'RENEW', true, v_cost, rec.expiry_date, v_new_end, CURRENT_DATE, 'Renewed automatically for ' || v_period, v_owner);
      ELSIF v_owner IS NOT NULL THEN
        FOREACH d IN ARRAY v_reminders LOOP
          IF rec.expiry_date - d = CURRENT_DATE THEN
            INSERT INTO public.notification_queue (recipient_id, target_user_id, entity_type, entity_id, module, action_type, actor, redirect_url, priority_level, payload)
            VALUES (v_owner, v_owner::TEXT, 'amc', rec.id::TEXT, 'amc', 'amc_renewal_due', 'System',
                    '/amc/' || CASE WHEN rec.contract_type = 'Subscription' THEN 'subscriptions' ELSE 'contracts' END || '/' || rec.id || '?tab=renewals',
                    CASE WHEN d <= 7 THEN 'HIGH' ELSE 'MEDIUM' END,
                    jsonb_build_object('title', 'Renewal in ' || d || ' days: ' || rec.software_name,
                                       'message', rec.software_name || ' ends on ' || to_char(rec.expiry_date, 'DD Mon YYYY') || '.'));
          END IF;
        END LOOP;
      END IF;
    END IF;
  END LOOP;
END;
$function$;

-- 7. Run it every day at 08:00 India time (02:30 UTC)
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') THEN
    PERFORM cron.unschedule(jobid) FROM cron.job WHERE jobname = 'amc_line_renewals';
    PERFORM cron.schedule('amc_line_renewals', '30 2 * * *', 'SELECT public.auto_process_amc_renewals();');
  END IF;
END $$;
