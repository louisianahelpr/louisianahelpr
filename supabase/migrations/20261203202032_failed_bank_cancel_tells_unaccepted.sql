-- JOB-499 (fix queue 12-03, Q1972): cancel_job_after_failed_bank_payment counts as hired (v_hired) a crew member
-- with a helper_id but no helper_confirmed_at, a single job's Helpr who had not confirmed, and a pending direct
-- offeree, and cancels the job under each of them. Its notices went only to the confirmed (v_told), so the rest
-- were never told the job was gone. Each of them now gets one "Job cancelled" notice: "<title>": This job was
-- cancelled; nothing is owed. Linked to /jobs?job=<id>. Deduped: DISTINCT, minus v_told, minus the poster.
--
-- Restated in full from 20261103010231_failed_bank_cancel_reposts_the_job.sql (the newest definition). The only
-- changes are the v_unaccepted declaration, the fill and notice loop after the confirmed-Helpr notices (its offeree
-- arm carries the job_payment_is_funded money gate, Q2093: this function acts on captured money only), and the unaccepted_told key in the result. No status, payment, fee, gift, poster-notice or confirmed-Helpr line moves.
-- SECURITY DEFINER and search_path as before. Grants restated: service_role only.
-- Replay-safe: the function is replaced in place and the grants are restated.
--
-- Guard: src/test/fixQueue1203/q1-09-unaccepted.test.ts. PGlite proof:
-- src/test/pglite/failedBankCancelTellsUnaccepted.pglite.mjs (red with NEW_MIGRATION=skip).

CREATE OR REPLACE FUNCTION public.cancel_job_after_failed_bank_payment(p_job_id uuid, p_payment_intent_id text, p_gift_card_id uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_job record;
  v_crew boolean;
  v_hired boolean;
  v_told uuid[] := ARRAY[]::uuid[];
  v_helper uuid;
  v_rows int;
  v_title text;
  v_gift jsonb;
  v_gift_back boolean := false;
  v_unaccepted uuid[] := ARRAY[]::uuid[];
BEGIN
  IF p_job_id IS NULL OR NULLIF(btrim(COALESCE(p_payment_intent_id, '')), '') IS NULL THEN
    RAISE EXCEPTION 'job_and_payment_intent_required' USING ERRCODE = '22023';
  END IF;

  SELECT j.id, j.title, j.customer_id, j.helper_id, j.helper_confirmed_at, j.helper_completed_at,
         j.status, j.payment_status, j.stripe_payment_intent_id, j.is_group_job,
         j.offered_to_helper_id, j.direct_offer_status, j.recurrence_days, j.parent_job_id
    INTO v_job
    FROM public.jobs j
   WHERE j.id = p_job_id
   FOR UPDATE;

  IF v_job.id IS NULL THEN
    RETURN jsonb_build_object('outcome', 'not_found');
  END IF;

  -- Decided under the row lock: a refund, cancel or release that committed
  -- first, or a new PaymentIntent, wins and nothing is written.
  IF v_job.stripe_payment_intent_id IS DISTINCT FROM p_payment_intent_id
     OR v_job.payment_status IS NULL
     OR v_job.payment_status NOT IN ('escrow', 'payout_pending') THEN
    RETURN jsonb_build_object('outcome', 'moved_on', 'payment_status', v_job.payment_status);
  END IF;

  -- Q1978: the Helpr's payout is already moving (a transfer claimed or sent
  -- before the job flips to 'released', or a dispute split under its
  -- settlement claim). Nothing is cancelled, un-escrowed or told here; the
  -- caller pages ops. A 'failed' payout row is money that never left.
  IF EXISTS (SELECT 1 FROM public.payout_transfers pt
              WHERE pt.job_id = v_job.id AND pt.status IS DISTINCT FROM 'failed')
     OR EXISTS (SELECT 1 FROM public.dispute_settlement_claims c
                 WHERE c.job_id = v_job.id) THEN
    RETURN jsonb_build_object('outcome', 'payout_moving', 'payment_status', v_job.payment_status);
  END IF;

  v_crew := v_job.is_group_job IS TRUE;
  IF v_crew THEN
    PERFORM 1 FROM public.group_job_helpers g WHERE g.job_id = v_job.id FOR UPDATE;
  END IF;

  v_hired := v_job.helper_id IS NOT NULL
    OR (v_job.offered_to_helper_id IS NOT NULL AND v_job.direct_offer_status = 'pending')
    OR (v_crew AND EXISTS (
          SELECT 1 FROM public.group_job_helpers g
           WHERE g.job_id = v_job.id AND g.helper_id IS NOT NULL));
  IF NOT v_hired THEN
    RETURN jsonb_build_object('outcome', 'not_hired');
  END IF;

  IF v_job.status::text NOT IN ('open', 'accepted', 'in_progress')
     OR v_job.payment_status = 'payout_pending'
     OR v_job.helper_completed_at IS NOT NULL
     OR v_job.recurrence_days IS NOT NULL
     OR v_job.parent_job_id IS NOT NULL
     OR (v_crew AND EXISTS (
          SELECT 1 FROM public.group_job_helpers g
           WHERE g.job_id = v_job.id AND g.helper_completed_at IS NOT NULL)) THEN
    RETURN jsonb_build_object('outcome', 'not_cancellable', 'status', v_job.status::text);
  END IF;

  -- Who is told: a Helpr who had confirmed, or each confirmed crew member.
  IF v_crew THEN
    SELECT COALESCE(array_agg(DISTINCT g.helper_id), ARRAY[]::uuid[]) INTO v_told
      FROM public.group_job_helpers g
     WHERE g.job_id = v_job.id AND g.helper_id IS NOT NULL AND g.helper_confirmed_at IS NOT NULL;
  ELSIF v_job.helper_id IS NOT NULL AND v_job.helper_confirmed_at IS NOT NULL THEN
    v_told := ARRAY[v_job.helper_id];
  END IF;

  PERFORM set_config('app.sanctioned_cancel', 'on', true);
  PERFORM set_config('app.payment_failed_cancel', 'on', true);
  PERFORM set_config('app.declutter_seller_fault_cancel', 'on', true);

  UPDATE public.jobs
     SET status = 'cancelled'::job_status,
         payment_status = 'failed',
         stripe_session_id = NULL,
         cancelled_by = NULL,
         cancelled_at = now(),
         cancellation_reason = 'The bank payment didn''t go through.',
         late_cancellation = false,
         cancellation_fee = 0,
         cancellation_fee_status = NULL,
         direct_offer_status = CASE WHEN direct_offer_status = 'pending' THEN 'expired' ELSE direct_offer_status END,
         direct_offer_expires_at = CASE WHEN direct_offer_status = 'pending' THEN NULL ELSE direct_offer_expires_at END
   WHERE id = v_job.id
     AND stripe_payment_intent_id = p_payment_intent_id
     AND payment_status IN ('escrow', 'payout_pending');
  GET DIAGNOSTICS v_rows = ROW_COUNT;

  PERFORM set_config('app.declutter_seller_fault_cancel', 'off', true);
  PERFORM set_config('app.payment_failed_cancel', 'off', true);
  PERFORM set_config('app.sanctioned_cancel', 'off', true);

  IF v_rows <> 1 THEN
    -- Unreachable under the FOR UPDATE above; fail closed rather than notify.
    RAISE EXCEPTION 'payment_failed_cancel_matched_% rows (job_id=%)', v_rows, v_job.id;
  END IF;

  -- A job part-paid by a gift card (create-payment's ACH gift-shortfall
  -- checkout, pi.metadata.gift_card_id): the completed checkout spent the
  -- gift, and the bank money never arrived, so the gift goes back. Exactly
  -- once: return_bounced_gift_card (20261017074500, Q1876) puts back the SAME
  -- row only while it is still 'redeemed' on this job, under this job's lock,
  -- and only now that the job is 'failed' with no checkout open. A redelivery
  -- finds it 'sent' with no job and answers not_consumed. Called dynamically
  -- so this function deploys before or after that one; until it exists the
  -- caller is told (gift.outcome 'not_deployed') and pages ops.
  IF p_gift_card_id IS NOT NULL THEN
    IF to_regprocedure('public.return_bounced_gift_card(uuid,uuid)') IS NULL THEN
      v_gift := jsonb_build_object('outcome', 'not_deployed');
    ELSE
      EXECUTE 'SELECT public.return_bounced_gift_card($1, $2)' INTO v_gift USING v_job.id, p_gift_card_id;
    END IF;
    -- A gift whose donation was refunded comes back unspendable: say nothing
    -- about it rather than promise a usable gift.
    v_gift_back := v_gift->>'outcome' = 'returned' AND v_gift->>'payment_status' = 'paid';
  END IF;

  v_title := COALESCE(v_job.title, 'Your job');

  IF v_job.customer_id IS NOT NULL THEN
    INSERT INTO public.notifications (user_id, job_id, title, message, type, link)
    VALUES (
      v_job.customer_id,
      v_job.id,
      'Bank payment failed, job cancelled',
      format('Your bank payment for "%s" didn''t go through, so the job has been cancelled. You haven''t been charged anything.%s%s Tap here to post it again with the details filled in.',
             v_title,
             CASE WHEN v_gift_back THEN ' Your gift card is back in your account.' ELSE '' END,
             CASE WHEN cardinality(v_told) > 1 THEN ' We''ve let your Helprs know.'
                  WHEN cardinality(v_told) = 1 THEN ' We''ve let your Helpr know.'
                  ELSE '' END),
      'warning',
      '/post-job?rebook=' || v_job.id::text
    );
  END IF;

  FOREACH v_helper IN ARRAY v_told LOOP
    INSERT INTO public.notifications (user_id, job_id, title, message, type, link)
    VALUES (
      v_helper,
      v_job.id,
      'Job cancelled',
      format('"%s" was cancelled because the payment for it didn''t go through.%s This doesn''t count against you.',
             v_title,
             CASE WHEN v_job.status::text = 'in_progress' THEN ' Please stop work on it.'
                  ELSE ' Please don''t start work on it.' END),
      'warning',
      '/jobs?job=' || v_job.id::text
    );
  END LOOP;

  -- JOB-499: everyone v_hired counted who had not confirmed. v_job was read before the cancel write, so a pending
  -- offer still reads 'pending' here.
  SELECT COALESCE(array_agg(DISTINCT x.uid), ARRAY[]::uuid[]) INTO v_unaccepted
    FROM (
      SELECT g.helper_id AS uid
        FROM public.group_job_helpers g
       WHERE v_crew AND g.job_id = v_job.id
         AND g.helper_id IS NOT NULL AND g.helper_confirmed_at IS NULL
      UNION ALL
      SELECT v_job.helper_id
       WHERE v_job.helper_id IS NOT NULL AND v_job.helper_confirmed_at IS NULL
      UNION ALL
      SELECT v_job.offered_to_helper_id
       WHERE v_job.offered_to_helper_id IS NOT NULL AND v_job.direct_offer_status = 'pending'
         -- Q2093: an offeree is told about an offer only once its money is in (always so here: the
         -- early return above needs escrow or payout_pending), stated on the notice itself.
         AND public.job_payment_is_funded(v_job.payment_status)
    ) x
   WHERE x.uid IS NOT NULL
     AND NOT (x.uid = ANY (v_told))
     AND x.uid IS DISTINCT FROM v_job.customer_id;

  FOREACH v_helper IN ARRAY v_unaccepted LOOP
    INSERT INTO public.notifications (user_id, job_id, title, message, type, link)
    VALUES (
      v_helper,
      v_job.id,
      'Job cancelled',
      format('"%s": This job was cancelled; nothing is owed.', v_title),
      'warning',
      '/jobs?job=' || v_job.id::text
    );
  END LOOP;

  RETURN jsonb_build_object(
    'outcome', 'cancelled',
    'from_status', v_job.status::text,
    'from_payment_status', v_job.payment_status,
    'helpers_told', to_jsonb(v_told),
    'unaccepted_told', to_jsonb(v_unaccepted),
    'gift', v_gift
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.cancel_job_after_failed_bank_payment(uuid, text, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.cancel_job_after_failed_bank_payment(uuid, text, uuid) TO service_role;
