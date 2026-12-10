-- Q2116 HIGH (lh-money-escrow@28a5ed3d7#2, re-scoped by the review of 8ef7cd25b): a paid quote job could fail to
-- hire its quoter and the poster was never told. Owner 2026-12-09: Quotes go on for everyone once this is fixed.
--
-- 1. respond_to_direct_offer: a DECLINE on an offer whose job is not paid (nor card-held: job_payment_is_listed) is
--    refused with job_not_funded. Restated VERBATIM from its newest definition,
--    20261103075222_offer_closed_on_cancel, with the one block marked CHANGED (Q2116 part 1).
-- 2. quote_job_funded_hires_quoter: restated VERBATIM from its newest definition,
--    20261102081647_quote_hire_catches_query_canceled, with the blocks marked CHANGED (Q2116 parts 2 and 3):
--    late money past the start names job_date_has_passed, and a hire that can NEVER complete (offer not pending, a
--    block, a ban or shadowban, the start passed, the quoter unknown) cancels the still-open job the way
--    auto-expire-jobs does, so void-cancelled-payments refunds it (and sends the refund notice), and the poster is
--    told at once ("Booking not completed"). A throw (the quoter may still accept by hand) and unfinished payout
--    setup (job_accept_pending) keep their old paths. Its trigger is unchanged.
-- 3. (Not SQL) create-payment refuses a quote job's checkout once the offer is not pending or the start passed
--    (supabase/functions/_shared/quoteJobPayable.ts), and the quote request screen reads helper_id (paid, not booked).
--
-- Replay-safe: CREATE OR REPLACE, REVOKE and GRANT only. No table, column or data change.
-- Proof: src/test/pglite/quoteHireFailsRefunds.pglite.mjs (applied 3x; NEW_MIGRATION=skip red; MUTANTs red).

CREATE OR REPLACE FUNCTION public.respond_to_direct_offer(p_job_id uuid, p_accept boolean)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_offered_to uuid;
  v_offer_status text;
  v_job_status text;
  v_expires_at timestamptz;
  v_customer uuid;
  v_now timestamptz := now();
  v_reason text;
  v_block text;
  v_done jsonb;
  v_pay text;
BEGIN
  -- Q1185: profile before job, the lock order of accept_job_offer and of the
  -- profiles trigger that completes pending accepts, so a Stripe status write
  -- landing mid-accept is either read fresh here or sees the pending row.
  PERFORM 1 FROM public.profiles WHERE user_id = auth.uid() FOR SHARE;

  -- Lock the job. Serializes against a concurrent poster cancel/reassign and
  -- against the expire_pending_direct_offers sweep.
  SELECT offered_to_helper_id, direct_offer_status, status, direct_offer_expires_at, customer_id, payment_status
    INTO v_offered_to, v_offer_status, v_job_status, v_expires_at, v_customer, v_pay
  FROM public.jobs
  WHERE id = p_job_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'job_not_found';
  END IF;

  -- Authorize on the OFFER, not on job ownership: the caller must be the
  -- helper this job was handed to.
  IF v_offered_to IS DISTINCT FROM auth.uid() THEN
    RAISE EXCEPTION 'not_your_offer';
  END IF;

  -- Q2011: an offer withdrawn by its job's cancel answers that the job is
  -- closed ("This job is no longer open."), not "isn't yours to respond to".
  IF v_offer_status = 'withdrawn' AND v_job_status IS DISTINCT FROM 'open' THEN
    RAISE EXCEPTION 'job_not_open';
  END IF;

  IF v_offer_status IS DISTINCT FROM 'pending' THEN
    RAISE EXCEPTION 'offer_not_pending';
  END IF;

  IF v_job_status IS DISTINCT FROM 'open' THEN
    RAISE EXCEPTION 'job_not_open';
  END IF;

  IF v_expires_at IS NOT NULL AND v_expires_at < v_now THEN
    RAISE EXCEPTION 'offer_expired';
  END IF;

  IF p_accept THEN
    -- Q345: no hire across a block, in either direction. The applications
    -- trigger (C10) would refuse the INSERT below anyway; naming it here gives
    -- the caller a code this RPC owns, and copy for it. Accept branch only:
    -- declining an offer across a block is still allowed.
    IF public.are_users_blocked(auth.uid(), v_customer) THEN
      RAISE EXCEPTION 'applicant_blocked' USING ERRCODE = '42501';
    END IF;

    -- Q1185 (re-review must-fix A, should-fix B): everything the deferred
    -- completion will check is checked now, so nobody is told "thanks" for an
    -- accept that can never complete.
    IF public.is_caller_banned() THEN
      RAISE EXCEPTION 'account_restricted' USING ERRCODE = '42501';
    END IF;
    v_block := public.direct_accept_block_reason(p_job_id, auth.uid());
    IF v_block = 'credential_tier_required' THEN
      RAISE EXCEPTION 'credential_tier_required' USING ERRCODE = '42501';
    ELSIF v_block = 'job_date_has_passed' THEN
      RAISE EXCEPTION 'job_date_has_passed' USING ERRCODE = '42501';
    ELSIF v_block = 'job_expired' THEN
      RAISE EXCEPTION 'job_expired' USING ERRCODE = '42501';
    ELSIF v_block = 'job_not_funded' THEN
      RAISE EXCEPTION 'job_not_funded' USING ERRCODE = '42501';
    ELSIF v_block = 'account_restricted' THEN
      RAISE EXCEPTION 'account_restricted' USING ERRCODE = '42501';
    ELSIF v_block IS NOT NULL THEN
      RAISE EXCEPTION 'offer_not_active';
    END IF;

    -- Q1185 (owner, 2026-10-03: "Same as a regular offer"): the accept needs
    -- payout setup and Stripe ID, as accept_job_offer's does. Unready, the
    -- direct offer stays exactly as it is (open, pending, on its own clock,
    -- the poster told nothing) and the yes is remembered in job_accept_pending;
    -- trg_profiles_complete_pending_accepts completes it once both are done.
    v_reason := public.helper_accept_block_reason(auth.uid());
    IF v_reason = 'helper_unknown' THEN
      RAISE EXCEPTION 'helper_unknown';
    END IF;
    IF v_reason IS NOT NULL THEN
      INSERT INTO public.job_accept_pending (job_id, helper_id)
      VALUES (p_job_id, auth.uid())
      ON CONFLICT (job_id) DO UPDATE
        SET helper_id = EXCLUDED.helper_id, requested_at = now()
        WHERE public.job_accept_pending.helper_id IS DISTINCT FROM EXCLUDED.helper_id;
      RETURN jsonb_build_object('action', 'pending_setup',
                                'missing', to_jsonb(public.helper_accept_missing(auth.uid())));
    END IF;

    -- Q2399: a ready Helpr on a held card: create-payment capture_hold charges
    -- the card first (the job moves to escrow), then this accept is retried.
    -- Read under the row lock taken above.
    IF v_pay = 'held' THEN
      RAISE EXCEPTION 'payment_not_captured' USING ERRCODE = '42501';
    END IF;

    -- Ready: the accept completes now, through the one completion both doors
    -- share (the poster is told "<name> accepted your offer"). NULL means it
    -- did not (the offer moved on between the check and the write): an error,
    -- never an answer the app shows as "Job accepted" (final review #4).
    v_done := public.complete_direct_offer_accept(p_job_id, auth.uid());
    IF v_done IS NULL THEN
      RAISE EXCEPTION 'offer_not_active';
    END IF;
    RETURN v_done;
  END IF;

  -- CHANGED (Q2116 part 1): an offer on a job that is not paid (or card-held) cannot be declined. The app never shows
  -- one (train J), so only a direct call reached this: the poster was then told "declined", could still pay, and the
  -- paid job opened to everyone at the agreed price with nobody hired. Read under the row lock taken above.
  IF NOT public.job_payment_is_listed(v_pay) THEN
    RAISE EXCEPTION 'job_not_funded' USING ERRCODE = '42501';
  END IF;

  -- CMP-4 (20261101071621): declining an instant booking IS the instant-book
  -- decline: its refusals (the window, a capture in flight) and its words
  -- ("can't make it ... not charged"), never the generic "declined your offer".
  IF EXISTS (SELECT 1 FROM public.jobs WHERE id = p_job_id AND instant_decline_until IS NOT NULL) THEN
    RETURN public.rpc_instant_book_decline(p_job_id);
  END IF;

  -- Decline: the offer closes, the job reopens to everyone. `offered_to_helper_id`
  -- is retained so the poster's own card can say who declined
  -- (activityStateLabel reads direct_offer_status = 'declined').
  UPDATE public.jobs
     SET direct_offer_status = 'declined',
         direct_offer_expires_at = NULL
   WHERE id = p_job_id;

  INSERT INTO public.notifications (user_id, title, message, type, link, job_id)
  SELECT customer_id,
         'Offer declined',
         -- Q2131: only a funded job is "open to everyone again".
         CASE WHEN public.job_payment_is_listed(payment_status) THEN
           'Your direct offer for "' || title || '" was declined. The job is open to everyone again.'
         ELSE
           'Your direct offer for "' || title || '" was declined.'
         END,
         'job_updates',
         '/posts?job=' || id::text,
         id
    FROM public.jobs
   WHERE id = p_job_id;

  RETURN jsonb_build_object('action', 'declined');
END;
$function$;

REVOKE ALL ON FUNCTION public.respond_to_direct_offer(uuid, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.respond_to_direct_offer(uuid, boolean) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.quote_job_funded_hires_quoter()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_quoter uuid;
  v_title  text;
  v_reason text;
  v_done   jsonb;
  v_err    text;
  v_state  text;
  v_final  boolean := false;  -- Q2116: the hire can never complete (not a throw, not unfinished setup)
  v_why    text;
  v_cancelled boolean := false;
BEGIN
  -- Only the FIRST funding: from the states the webhooks promote a checkout
  -- from (checkoutSessionCompleted, paymentIntentSucceeded). A redelivered
  -- webhook writes escrow over escrow (funded -> funded) and does nothing; a
  -- cancel or chargeback put back to escrow ('cancelling' / 'chargeback' ->
  -- escrow) is not the poster paying and never hires (lh-money-escrow review
  -- of 28a5ed3d7, M1; notify_on_payment_escrowed skips the same two).
  IF NOT public.job_payment_is_funded(NEW.payment_status::text)
     OR NOT (OLD.payment_status IS NULL OR OLD.payment_status::text IN ('unpaid', 'failed', 'abandoned')) THEN
    RETURN NULL;
  END IF;
  -- Booked from an agreed quote, and offered to the quoter who won it. Not
  -- locked: cancel_quote_request locks request then job, and this already
  -- holds the job; it waits for this transaction and then sees the job funded.
  IF NOT public.quote_job_offered_to_quoter(NEW.id, NEW.offered_to_helper_id) THEN
    RETURN NULL;
  END IF;
  v_quoter := NEW.offered_to_helper_id;
  SELECT r.title INTO v_title
    FROM public.job_quote_requests r
   WHERE r.job_id = NEW.id AND r.status = 'agreed'
   LIMIT 1;
  -- Still the pending direct offer book_accepted_quote made. A paid quote job
  -- whose offer already lapsed (expire_pending_direct_offers, 48 h from
  -- booking) hires nobody: recorded, never silent (lh-silent-failure review of
  -- 28a5ed3d7, S1).
  IF NEW.status::text <> 'open' OR NEW.direct_offer_status IS DISTINCT FROM 'pending' THEN
    v_reason := 'offer_not_pending:' || COALESCE(NEW.direct_offer_status, 'null') || '/' || NEW.status::text;
    v_done := NULL;
  ELSE

  BEGIN
    -- Everything the completion itself would refuse (a block either way, a
    -- ban or shadowban, the offer expired, the start passed, a credential
    -- tier) is checked FIRST, exactly as respond_to_direct_offer checks it
    -- before it remembers a yes: such a quoter is never told "you're booked"
    -- (across a block that would be contact), and the paid job is logged below
    -- (lh-authz-rls review of 28a5ed3d7, S1).
    v_reason := public.direct_accept_block_reason(NEW.id, v_quoter);
    -- CHANGED (Q2116 part 2): money that lands after the start cutoff (a late-settling bank payment) restarts the
    -- offer clock into the past, so the block reads offer_expired; the real reason is that the start passed.
    IF v_reason = 'offer_expired' AND NEW.date_needed IS NOT NULL
       AND public.job_offer_cutoff(NEW.date_needed, NEW.start_time) <= now() THEN
      v_reason := 'job_date_has_passed';
    END IF;
    IF v_reason IS NULL THEN
      v_reason := public.helper_accept_block_reason(v_quoter);
    ELSE
      v_reason := 'offer_blocked:' || v_reason;
    END IF;
    IF v_reason IS NOT NULL AND v_reason <> 'helper_unknown' AND v_reason NOT LIKE 'offer_blocked:%' THEN
      -- Payout setup or Stripe ID unfinished: the yes is remembered exactly as
      -- respond_to_direct_offer remembers it, and completes when setup is done
      -- (trg_profiles_complete_pending_accepts).
      INSERT INTO public.job_accept_pending (job_id, helper_id)
      VALUES (NEW.id, v_quoter)
      ON CONFLICT (job_id) DO NOTHING;
      PERFORM public.quote_notify_to(v_quoter, 'Finish setup to start',
        'Payment arrived for "' || COALESCE(v_title, 'your quote') || '". Finish your payout setup and ID check and you''re booked.',
        NEW.customer_id, false, NULL, NEW.id, true);
      RETURN NULL;
    END IF;
    IF v_reason IS NULL THEN
      v_done := public.complete_direct_offer_accept(NEW.id, v_quoter);
    END IF;
  -- CHANGED (Q2127): WHEN OTHERS does not catch query_canceled (SQLSTATE 57014: a statement_timeout or a cancel), so
  -- a timeout during the hire rolled back the webhook's whole escrow write. It is caught by name here: the payment
  -- write lands, the job is not hired, and the failure is logged below with its sqlstate (the quoter may still accept
  -- by hand). Postgres arms the statement timer once per statement, so after this catch the rest of this trigger and
  -- the webhook's write run unbounded; they are a few single-row writes.
  EXCEPTION WHEN OTHERS OR query_canceled THEN
    v_done := NULL;
    v_err := SQLERRM;
    v_state := SQLSTATE;
  END;
  END IF;

  -- From here nothing may abort the webhook's payment write (lh-silent-failure
  -- review of 28a5ed3d7, S2): each statement has its own subtransaction, and
  -- a failure of the record itself is raised as a WARNING into the Postgres log.
  IF v_done IS NULL THEN
    -- Not hired: the payment write still lands, the direct offer stays as it
    -- is (the quoter can accept a pending one by hand), and this is recorded.
    -- CHANGED (Q2116 part 3): unless the hire can NEVER complete (the offer is not pending, a block, a ban, the start
    -- passed, the quoter unknown): then the job is cancelled below so its payment is refunded, and the poster is told.
    v_final := v_reason IS NOT NULL;
    BEGIN
      INSERT INTO public.error_logs (severity, message, url, tags, context)
      -- CHANGED (Q2116, review #6): a job cancelled below for a refund is handled, so a warning; a failed cancel
      -- writes its own 'error' row.
      VALUES (CASE WHEN NEW.is_seed THEN 'info' WHEN v_final AND NEW.status::text = 'open' THEN 'warning' ELSE 'error' END,
              'Paid quote job did not hire its quoter automatically',
              format('/admin?view=jobs&job=%s', NEW.id),
              jsonb_build_object('source', 'quote_job_funded_hires_quoter', 'job_id', NEW.id::text),
              jsonb_build_object('quoter_id', v_quoter, 'block_reason', v_reason,
                                 'sqlstate', v_state, 'error', v_err));
    EXCEPTION WHEN OTHERS THEN
      RAISE WARNING 'quote_job_funded_hires_quoter: job % not hired (%), and the error_logs row failed: %',
        NEW.id, COALESCE(v_reason, v_err), SQLERRM;
    END;
    -- The completion THREW (nothing refused it): the offer is still the
    -- quoter's to accept by hand, and section 8 kept the direct-offer notice
    -- back for this job, so the quoter hears it here (lh-money-escrow review
    -- of 8ef7cd25b, #2). Only when the offer is re-read live as still pending,
    -- open and in time, and never across a block (the throw may have been the
    -- block check itself).
    IF v_err IS NOT NULL AND v_reason IS NULL THEN
      BEGIN
        -- FOR SHARE: this transaction already holds the row (its payment write
        -- fired this trigger), so the lock costs nothing; it keeps the read a
        -- locked one for scripts/check-race-class.mjs.
        PERFORM 1 FROM public.jobs j
         WHERE j.id = NEW.id AND j.status::text = 'open' AND j.helper_id IS NULL
           AND j.offered_to_helper_id = v_quoter AND j.direct_offer_status = 'pending'
           AND (j.direct_offer_expires_at IS NULL OR j.direct_offer_expires_at > now())
           AND (j.date_needed IS NULL OR public.job_offer_cutoff(j.date_needed, j.start_time) > now())
         FOR SHARE;
        IF FOUND AND NOT public.are_users_blocked(v_quoter, NEW.customer_id) THEN
          PERFORM public.quote_notify_to(v_quoter, 'Accept to start',
            'Payment arrived for "' || COALESCE(v_title, 'your quote') || '". Accept the direct offer to start.',
            NEW.customer_id, false, NULL, NEW.id, false);
        END IF;
      EXCEPTION WHEN OTHERS THEN
        RAISE WARNING 'quote_job_funded_hires_quoter: accept-by-hand notice for job % failed: %', NEW.id, SQLERRM;
      END;
    END IF;
    -- CHANGED (Q2116 part 3): the hire can never complete. Before this the paid job stayed open (offered to nobody,
    -- or opened to everyone at the agreed price) and the poster heard nothing until auto-expire-jobs cancelled it
    -- after its date. Now it is cancelled at once, the way auto-expire-jobs cancels (status 'cancelled', no
    -- cancelled_by: nobody's fault, no cancellation fee), so void-cancelled-payments refunds its payment (Part A:
    -- cancelled + escrow) and sends the refund notice with the amount. Only a job still open with nobody hired; this
    -- UPDATE does not name payment_status, so this trigger does not fire again. A pending offer to a quoter blocked
    -- either way is closed as 'expired', so zzz_jobs_cancel_tells_offered_helpr sends nothing across the block; any
    -- other quoter hears "Offer closed" from that trigger as on every cancel.
    IF v_final AND NEW.status::text = 'open' THEN
      v_why := CASE
        WHEN v_reason = 'job_date_has_passed' OR v_reason = 'offer_blocked:job_date_has_passed'
          THEN 'the job''s start time passed before your payment arrived'
        WHEN v_reason LIKE 'offer_not_pending:%' OR v_reason IN ('offer_blocked:offer_expired', 'offer_blocked:offer_not_active', 'offer_blocked:job_expired')
          THEN 'the offer to them was no longer open'
        ELSE 'they can''t take this job anymore'
      END;
      BEGIN
        UPDATE public.jobs
           SET status = 'cancelled',
               cancelled_at = now(),
               cancellation_reason = 'Quote booking could not be completed when payment arrived (' || v_reason || ')',
               direct_offer_status = CASE
                 WHEN direct_offer_status = 'pending' AND public.are_users_blocked(v_quoter, NEW.customer_id) THEN 'expired'
                 ELSE direct_offer_status END,
               direct_offer_expires_at = NULL
         WHERE id = NEW.id AND status::text = 'open' AND helper_id IS NULL;
        v_cancelled := FOUND;
      -- query_canceled by name too (Q2127): a timeout in the cancel's triggers must not undo the escrow write.
      EXCEPTION WHEN OTHERS OR query_canceled THEN
        v_cancelled := false;
        BEGIN
          INSERT INTO public.error_logs (severity, message, url, tags, context)
          VALUES (CASE WHEN NEW.is_seed THEN 'info' ELSE 'error' END,
                  'Paid quote job not hired and could not be cancelled for a refund',
                  format('/admin?view=jobs&job=%s', NEW.id),
                  jsonb_build_object('source', 'quote_job_funded_hires_quoter', 'job_id', NEW.id::text),
                  jsonb_build_object('quoter_id', v_quoter, 'block_reason', v_reason, 'sqlstate', SQLSTATE, 'error', SQLERRM));
        EXCEPTION WHEN OTHERS OR query_canceled THEN
          RAISE WARNING 'quote_job_funded_hires_quoter: job % not cancelled, and the error_logs row failed: %', NEW.id, SQLERRM;
        END;
      END;
      -- The poster is told either way: refunded, or (the cancel failed, logged above) that we are on it.
      IF NEW.customer_id IS NOT NULL THEN
        BEGIN
          INSERT INTO public.notifications (user_id, title, message, type, link, job_id)
          VALUES (NEW.customer_id,
                  'Booking not completed',
                  CASE WHEN v_cancelled THEN
                    'We couldn''t book your Helpr for "' || COALESCE(v_title, NEW.title, 'your job') || '" because ' || v_why
                      || ', so the job is cancelled and your payment is being refunded, less any fees we can''t return. We''ll tell you the amount when the refund goes out.'
                  ELSE
                    'Your payment for "' || COALESCE(v_title, NEW.title, 'your job') || '" arrived, but we couldn''t book your Helpr because '
                      || v_why || '. We''re looking into it and will sort out your refund.'
                  END,
                  'job_updates',
                  '/posts?job=' || NEW.id::text,
                  NEW.id);
        EXCEPTION WHEN OTHERS OR query_canceled THEN
          RAISE WARNING 'quote_job_funded_hires_quoter: the Booking not completed notice for job % failed: %', NEW.id, SQLERRM;
        END;
      END IF;
    END IF;
    RETURN NULL;
  END IF;

  -- complete_job_accept already told the poster "<name> accepted your offer".
  BEGIN
    PERFORM public.quote_notify_to(v_quoter, 'You''re booked',
      'Payment arrived for "' || COALESCE(v_title, 'your quote') || '". You''re hired for it.',
      NEW.customer_id, false, NULL, NEW.id, false);
  EXCEPTION WHEN OTHERS THEN
    BEGIN
      INSERT INTO public.error_logs (severity, message, tags, context)
      VALUES ('error', 'Quote hire notice not sent',
              jsonb_build_object('source', 'quote_job_funded_hires_quoter', 'job_id', NEW.id::text),
              jsonb_build_object('quoter_id', v_quoter, 'sqlstate', SQLSTATE, 'error', SQLERRM));
    EXCEPTION WHEN OTHERS THEN
      RAISE WARNING 'quote_job_funded_hires_quoter: hire notice for job % failed: %', NEW.id, SQLERRM;
    END;
  END;
  RETURN NULL;
END;
$fn$;
REVOKE ALL ON FUNCTION public.quote_job_funded_hires_quoter() FROM PUBLIC, anon, authenticated;
