-- =============================================================================
-- Wave 1 Security & Integrity Migration
-- 1. Lock down Messenger RLS SELECT to conversation participants (active users,
--    no module-gating required because Chandak Messenger is default core UX).
-- 2. Allow 'task_card' and 'meeting_invite' in messenger_messages.message_type.
-- 3. Make AMC transaction license counter & renewal expiry triggers handle
--    INSERT, UPDATE (incl. soft-delete), and DELETE atomically.
-- =============================================================================

-- 1. Participant membership helper (avoids recursive RLS evaluation)
CREATE OR REPLACE FUNCTION public.is_messenger_participant(p_conversation_id uuid)
RETURNS boolean
LANGUAGE sql
SECURITY DEFINER
STABLE
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.messenger_participants mp
    JOIN public.user_master um ON um.id = mp.user_id
    WHERE mp.conversation_id = p_conversation_id
      AND mp.user_id = auth.uid()
      AND um.is_active = true
      AND COALESCE(um.is_deleted, false) = false
  );
$$;

REVOKE ALL ON FUNCTION public.is_messenger_participant(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_messenger_participant(uuid) TO authenticated;

-- Replace cross-DM read policies with strict participant-only read policies
DROP POLICY IF EXISTS p2_messenger_conversations_messenger_read ON public.messenger_conversations;
CREATE POLICY p2_messenger_conversations_messenger_read
  ON public.messenger_conversations FOR SELECT TO authenticated
  USING (public.is_messenger_participant(id));

DROP POLICY IF EXISTS p2_messenger_messages_messenger_read ON public.messenger_messages;
CREATE POLICY p2_messenger_messages_messenger_read
  ON public.messenger_messages FOR SELECT TO authenticated
  USING (public.is_messenger_participant(conversation_id));

DROP POLICY IF EXISTS p2_messenger_participants_messenger_read ON public.messenger_participants;
CREATE POLICY p2_messenger_participants_messenger_read
  ON public.messenger_participants FOR SELECT TO authenticated
  USING (public.is_messenger_participant(conversation_id));

DROP POLICY IF EXISTS p2_messenger_reactions_messenger_read ON public.messenger_reactions;
CREATE POLICY p2_messenger_reactions_messenger_read
  ON public.messenger_reactions FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.messenger_messages mm
      WHERE mm.id = messenger_reactions.message_id
        AND public.is_messenger_participant(mm.conversation_id)
    )
  );

-- 2. Expand messenger_messages.message_type CHECK constraint cleanly
DO $$
DECLARE
  chk_name text;
BEGIN
  FOR chk_name IN
    SELECT conname
    FROM pg_constraint
    WHERE conrelid = 'public.messenger_messages'::regclass
      AND contype = 'c'
      AND pg_get_constraintdef(oid) ILIKE '%message_type%'
  LOOP
    EXECUTE format('ALTER TABLE public.messenger_messages DROP CONSTRAINT IF EXISTS %I', chk_name);
  END LOOP;

  ALTER TABLE public.messenger_messages
    ADD CONSTRAINT messenger_messages_message_type_check
    CHECK (message_type IN ('text', 'image', 'file', 'voice', 'system', 'task_card', 'meeting_invite'));
END $$;

-- 3a. Atomic AMC transaction license counter trigger (INSERT + UPDATE + DELETE)
CREATE OR REPLACE FUNCTION public.sync_amc_transactions()
RETURNS TRIGGER AS $$
DECLARE
  v_old_contrib integer := 0;
  v_new_contrib integer := 0;
  v_delta integer := 0;
  v_amc_id uuid;
BEGIN
  IF TG_OP = 'DELETE' OR TG_OP = 'UPDATE' THEN
    IF COALESCE(OLD.is_deleted, false) = false AND COALESCE(OLD.licenses_added, 0) > 0 THEN
      v_old_contrib := OLD.licenses_added;
    END IF;
    v_amc_id := OLD.amc_id;
  END IF;

  IF TG_OP = 'INSERT' OR TG_OP = 'UPDATE' THEN
    IF COALESCE(NEW.is_deleted, false) = false AND COALESCE(NEW.licenses_added, 0) > 0 THEN
      v_new_contrib := NEW.licenses_added;
    END IF;
    v_amc_id := NEW.amc_id;
  END IF;

  v_delta := v_new_contrib - v_old_contrib;
  IF v_amc_id IS NOT NULL AND v_delta <> 0 THEN
    UPDATE public.software_amc
    SET total_licenses = GREATEST(COALESCE(total_licenses, 0) + v_delta, 0)
    WHERE id = v_amc_id;
  END IF;

  RETURN NULL;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

DROP TRIGGER IF EXISTS trigger_sync_amc_transactions ON public.amc_transactions;
CREATE TRIGGER trigger_sync_amc_transactions
AFTER INSERT OR UPDATE OR DELETE ON public.amc_transactions
FOR EACH ROW EXECUTE FUNCTION public.sync_amc_transactions();

-- 3b. Atomic AMC renewal expiry reconciliation trigger (INSERT + UPDATE + DELETE)
CREATE OR REPLACE FUNCTION public.sync_amc_renewals()
RETURNS TRIGGER AS $$
DECLARE
  v_amc_id uuid := COALESCE(NEW.amc_id, OLD.amc_id);
  v_latest_expiry date;
BEGIN
  IF v_amc_id IS NULL THEN
    RETURN NULL;
  END IF;

  SELECT MAX(new_expiry) INTO v_latest_expiry
  FROM public.amc_renewals
  WHERE amc_id = v_amc_id;

  IF v_latest_expiry IS NOT NULL THEN
    UPDATE public.software_amc
    SET expiry_date = v_latest_expiry
    WHERE id = v_amc_id;
  END IF;

  RETURN NULL;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

DROP TRIGGER IF EXISTS trigger_sync_amc_renewals ON public.amc_renewals;
CREATE TRIGGER trigger_sync_amc_renewals
AFTER INSERT OR UPDATE OR DELETE ON public.amc_renewals
FOR EACH ROW EXECUTE FUNCTION public.sync_amc_renewals();
