-- AMC ledger: advances and credit notes need their own statuses so that every screen and
-- report that counts "Pending" or "Paid" invoices keeps counting invoices only.
--   Open     = advance paid, not yet used against an invoice
--   Adjusted = advance used against an invoice (adjusts_entry_id)
--   Recorded = credit note
-- Existing rows are all Pending or Paid and are not touched.
ALTER TABLE public.amc_invoices DROP CONSTRAINT IF EXISTS amc_invoices_status_check;
ALTER TABLE public.amc_invoices
  ADD CONSTRAINT amc_invoices_status_check
  CHECK (status = ANY (ARRAY['Pending', 'Paid', 'Cancelled', 'Open', 'Adjusted', 'Recorded']));

NOTIFY pgrst, 'reload schema';
