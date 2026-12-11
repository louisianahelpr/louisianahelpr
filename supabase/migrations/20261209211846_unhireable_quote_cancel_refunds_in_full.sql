-- Owner 2026-12-09 ~3:45 PM ("Full refund"): when a paid quote job is cancelled because its quoter can't be hired
-- (Q2116, 20261209203135), the poster gets EVERYTHING back: the service/card fee, a first job's $2 setup fee and the
-- tax on them. The business absorbs Stripe's fee; the Helpr pays nothing (never hired). Every other cancel keeps
-- today's rules.
--
-- 1. jobs.quote_unhireable_cancelled_at (timestamptz): the server-owned full-refund marker, the same shape as
--    jobs.no_show_reported_at (20261111213317). Keyed on a column, not on cancellation_reason text, because the
--    reason is free text other paths write.
-- 2. trg_quote_unhireable_marker_server_owned: no client role sets or changes it; only a server context or
--    quote_job_funded_hires_quoter's cancel (transaction-local app.quote_unhireable_cancel, set around its UPDATE).
-- 3. quote_job_funded_hires_quoter restated VERBATIM from its newest definition (20261209203135); the only changes
--    are marked CHANGED: the cancel stamps the marker, and the poster's notice promises a full refund.
-- 4. void-cancelled-payments reads the marker and refunds in full (the F272 no-show path), with its own notice line.
--
-- Backfill: a job 20261209203135 already cancelled this way and not yet refunded (still escrow, no cancelled_by) gets
-- the marker, so it is refunded in full too. Replay-safe: IF NOT EXISTS, CREATE OR REPLACE, DROP/CREATE TRIGGER, REVOKE/GRANT.
-- Proof: src/test/pglite/quoteHireFailsRefunds.pglite.mjs (marker cases), and
-- src/test/edge/void-cancelled-payments.quoteUnhireableFullRefund.test.ts.
-- Sensitive: money (keys a refund) + authz (a new server-owned jobs column and its write lock).

ALTER TABLE public.jobs ADD COLUMN IF NOT EXISTS quote_unhireable_cancelled_at timestamptz;
COMMENT ON COLUMN public.jobs.quote_unhireable_cancelled_at IS
  'Set only by quote_job_funded_hires_quoter (20261209211846) when it cancels a paid quote job whose quoter can never be hired; never cleared. void-cancelled-payments refunds such a job IN FULL (owner 12-09). No client role writes it (trg_quote_unhireable_marker_server_owned).';

UPDATE public.jobs
   SET quote_unhireable_cancelled_at = COALESCE(cancelled_at, now())
 WHERE status::text = 'cancelled'
   AND payment_status::text = 'escrow'
   AND cancelled_by IS NULL
   AND helper_id IS NULL
   AND cancellation_reason LIKE 'Quote booking could not be completed when payment arrived (%'
   AND quote_unhireable_cancelled_at IS NULL;

CREATE OR REPLACE FUNCTION public.enforce_quote_unhireable_marker_server_owned()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $fn$
BEGIN
  IF public.is_server_context()
     OR current_setting('app.quote_unhireable_cancel', true) = '1' THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW.quote_unhireable_cancelled_at IS NOT NULL THEN
      RAISE EXCEPTION 'quote_unhireable_marker_locked: jobs.quote_unhireable_cancelled_at is set only by quote_job_funded_hires_quoter'
        USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
  END IF;
  IF NEW.quote_unhireable_cancelled_at IS DISTINCT FROM OLD.quote_unhireable_cancelled_at THEN
    RAISE EXCEPTION 'quote_unhireable_marker_locked: jobs.quote_unhireable_cancelled_at is set only by quote_job_funded_hires_quoter (job_id=%)', OLD.id
      USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$fn$;

REVOKE ALL ON FUNCTION public.enforce_quote_unhireable_marker_server_owned() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_quote_unhireable_marker_server_owned ON public.jobs;
CREATE TRIGGER trg_quote_unhireable_marker_server_owned
  BEFORE INSERT OR UPDATE ON public.jobs
  FOR EACH ROW EXECUTE FUNCTION public.enforce_quote_unhireable_marker_server_owned();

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
        -- CHANGED (owner 12-09 "Full refund"): the cancel stamps the server-owned full-refund marker in the same
        -- UPDATE, so void-cancelled-payments refunds every cent (card fee, setup fee and their tax included).
        PERFORM set_config('app.quote_unhireable_cancel', '1', true);
        UPDATE public.jobs
           SET status = 'cancelled',
               cancelled_at = now(),
               quote_unhireable_cancelled_at = COALESCE(quote_unhireable_cancelled_at, now()),
               cancellation_reason = 'Quote booking could not be completed when payment arrived (' || v_reason || ')',
               direct_offer_status = CASE
                 WHEN direct_offer_status = 'pending' AND public.are_users_blocked(v_quoter, NEW.customer_id) THEN 'expired'
                 ELSE direct_offer_status END,
               direct_offer_expires_at = NULL
         WHERE id = NEW.id AND status::text = 'open' AND helper_id IS NULL;
        v_cancelled := FOUND;
        PERFORM set_config('app.quote_unhireable_cancel', '', true);
      -- query_canceled by name too (Q2127): a timeout in the cancel's triggers must not undo the escrow write.
      EXCEPTION WHEN OTHERS OR query_canceled THEN
        v_cancelled := false;
        PERFORM set_config('app.quote_unhireable_cancel', '', true);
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
                      || ', so the job is cancelled and you''ll get a full refund. We''ll let you know when it''s on its way.'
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

-- The new column gets the same column-level SELECT grant as every other readable jobs column (as 20261111213317).
GRANT SELECT (quote_unhireable_cancelled_at) ON public.jobs TO authenticated;
DO $$
BEGIN
  IF to_regprocedure('public.sync_jobs_select_grants()') IS NOT NULL THEN
    PERFORM public.sync_jobs_select_grants();
  END IF;
END $$;
