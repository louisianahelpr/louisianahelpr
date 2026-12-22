-- FTU-1456 (audit 12-21): notices call the payout step what the button does, "Add your bank" ("Finish with Stripe" when
-- Stripe wants more). Notice words only: no amount, rule, link or grant changes. Each function is restated from its newest
-- definition. REPLAY-SAFE: CREATE OR REPLACE keeps the grants.

-- complete_pending_accepts_on_setup: restated from 20261109211412_notices_plain_back_office_words.sql
CREATE OR REPLACE FUNCTION public.complete_pending_accepts_on_setup()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  r        record;
  v_poster text;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.job_accept_pending p WHERE p.helper_id = NEW.user_id) THEN
    RETURN NULL;
  END IF;
  IF public.helper_accept_block_reason(NEW.user_id) IS NOT NULL THEN
    RETURN NULL;
  END IF;
  -- A ban in force (is_caller_banned's predicate) completes nothing; the
  -- pending row waits and goes when the offer moves on (review #6: in server
  -- context enforce_ban_gate is skipped, so the poster would hear "accepted").
  IF NEW.ban_status IN ('banned', 'temp_banned', 'permanently_banned')
     AND (NEW.ban_status <> 'temp_banned'
          OR NEW.auto_suspended_until IS NULL
          OR NEW.auto_suspended_until > now()) THEN
    RETURN NULL;
  END IF;
  -- Q1919: the per-Helpr schedule lock respond_job_schedule_change takes
  -- (complete_direct_offer_accept below takes it too), taken here BEFORE the
  -- FOR UPDATE OF j loop: if it were first taken inside the loop, this
  -- trigger would hold one job plus the lock while the cursor waits for the
  -- next job, which respond_to_direct_offer can hold while it waits for the
  -- lock (a wait cycle). The lock and the loop sit in one block that catches a
  -- deadlock: a wait cycle can still form with a call that holds one of these
  -- jobs and then waits for this lock (respond_to_direct_offer on a job the
  -- cursor also wants, or respond_job_schedule_change on a booked job awaiting
  -- this Helpr's setup), and the deadlock error used to roll back the Stripe
  -- status write this trigger runs inside. Now that write is kept, the
  -- pending accepts wait (completed by the next Stripe update of this row, as
  -- a failed one below is), and the miss is logged.
  BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('helpr_schedule:' || NEW.user_id::text));
  FOR r IN
    -- seed: a seed job, or a seed/test Helpr (detect_stuck_payments' rule)
    SELECT p.job_id, j.title, j.customer_id,
           coalesce(j.is_seed OR NEW.is_seed, false) AS seed,
           (j.status = 'open') AS direct
      FROM public.job_accept_pending p
      JOIN public.jobs j ON j.id = p.job_id
     WHERE p.helper_id = NEW.user_id
       AND (  -- a Hire's offer (Q1180)
              (j.status = 'accepted' AND j.helper_id = p.helper_id)
              -- a direct offer still live and still this Helpr's (Q1185)
           OR (j.status = 'open' AND j.helper_id IS NULL
               AND j.offered_to_helper_id = p.helper_id
               AND j.direct_offer_status = 'pending'
               AND (j.direct_offer_expires_at IS NULL OR j.direct_offer_expires_at >= now())
               -- anything that would refuse it now (a block, the date passing, a
               -- tier, a ban): completes nothing, logs nothing
               AND public.direct_accept_block_reason(p.job_id, p.helper_id) IS NULL))
     ORDER BY p.requested_at
       FOR UPDATE OF j
  LOOP
    -- One job that cannot complete never rolls back the Stripe status write
    -- this trigger runs inside (review #3; settle_one_off_jobs_for_banned_account's
    -- pattern): it is logged, and the rest still complete.
    BEGIN
      -- (parenthesised: plpgsql's IF reads its condition up to the first THEN)
      IF (CASE WHEN r.direct THEN public.complete_direct_offer_accept(r.job_id, NEW.user_id) IS NOT NULL
               ELSE public.complete_job_accept(r.job_id) END) THEN
        SELECT public.member_display_name(pp.full_name, 'the person who posted it') INTO v_poster
          FROM public.profiles pp WHERE pp.user_id = r.customer_id;
        INSERT INTO public.notifications (user_id, title, message, type, link, job_id)
        VALUES (
          NEW.user_id,
          'You''re all set',
          'Your bank and ID check are done, so you''ve accepted "' || COALESCE(r.title, 'the job')
            || '", and ' || COALESCE(v_poster, 'the person who posted it') || ' has been told.',
          'job_updates',
          '/jobs?job=' || r.job_id::text,
          r.job_id
        );
      END IF;
    EXCEPTION WHEN OTHERS THEN
      -- A seed/E2E job logs under the '-seed' source, which
      -- error_log_is_seed() keeps out of Slack and the alert ledger.
      INSERT INTO public.error_logs (severity, message, tags, context)
      VALUES (
        CASE WHEN r.seed THEN 'info' ELSE 'error' END,
        'pending accept completion failed',
        jsonb_build_object('source', 'complete_pending_accepts_on_setup' || CASE WHEN r.seed THEN '-seed' ELSE '' END,
                           'seed', r.seed, 'job_id', r.job_id::text),
        jsonb_build_object('job_id', r.job_id, 'helper_id', NEW.user_id, 'err', SQLERRM, 'sqlstate', SQLSTATE)
      );
    END;
  END LOOP;
  EXCEPTION WHEN deadlock_detected THEN
    INSERT INTO public.error_logs (severity, message, tags, context)
    VALUES (
      CASE WHEN coalesce(NEW.is_seed, false) THEN 'info' ELSE 'error' END,
      'pending accept completion deadlocked',
      jsonb_build_object('source', 'complete_pending_accepts_on_setup' || CASE WHEN coalesce(NEW.is_seed, false) THEN '-seed' ELSE '' END,
                         'seed', coalesce(NEW.is_seed, false), 'user_id', NEW.user_id::text),
      jsonb_build_object('user_id', NEW.user_id, 'helper_id', NEW.user_id,
                         'pending_count', (SELECT count(*) FROM public.job_accept_pending p WHERE p.helper_id = NEW.user_id),
                         'err', SQLERRM, 'sqlstate', SQLSTATE)
    );
  END;
  RETURN NULL;
END;
$function$
;

-- declutter_complete_handover: restated from 20261211001000_q4_64_payout_notices_say_you_money.sql
CREATE OR REPLACE FUNCTION public.declutter_complete_handover(p_order_id uuid, p_by text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  o public.declutter_orders;
  v_debt integer;
  v_payout uuid;
  v_task public.helpr_tasks;
  v_task_out jsonb;
  v_rate integer;
  -- Manager mode phase 2: the manager's share of this sale (0 when none was locked at payment).
  v_share integer := 0;
  v_ms public.declutter_order_manager_shares;
  v_mpay uuid;
  v_split text := '';
BEGIN
  SELECT * INTO o FROM public.declutter_orders WHERE id = p_order_id;
  IF o.status = 'handed_over' THEN
    RETURN jsonb_build_object('result', 'already_handed_over');
  END IF;
  IF o.status IS DISTINCT FROM 'paid' THEN
    RAISE EXCEPTION 'order_not_paid' USING ERRCODE = '55000';
  END IF;
  IF p_by <> 'admin' AND EXISTS (SELECT 1 FROM public.declutter_problems p WHERE p.order_id = o.id AND p.status = 'open') THEN
    RAISE EXCEPTION 'problem_open' USING ERRCODE = '55000',
      HINT = 'A problem was reported on this sale. Our team decides before anyone is paid.';
  END IF;
  -- Slice 5: a delivery.
  IF o.handover = 'delivery' THEN
    SELECT t.* INTO v_task FROM public.declutter_order_deliveries od JOIN public.helpr_tasks t ON t.id = od.task_id
     WHERE od.order_id = o.id FOR UPDATE OF t;
    IF v_task.status IN ('picked_up', 'delivered') THEN
      v_task_out := public.helpr_task_confirm(v_task.id,
        CASE p_by WHEN 'code' THEN 'code' WHEN 'buyer' THEN 'customer' WHEN 'admin' THEN 'admin' ELSE 'auto' END, NULL);
    -- CHANGED (BUY-36): or the buyer collected it from a Helpr who couldn't finish (helpr_task_customer_confirm failed the task, unpaid).
    ELSIF v_task.status = 'confirmed' OR (p_by = 'admin' AND v_task.status = 'failed')
          OR (v_task.status = 'failed' AND v_task.stuck_stage = 'collecting') THEN
      -- Already confirmed, or the damage decision (row 43) that failed the
      -- task itself and refunds the whole order on its own: nothing more here.
      NULL;
    ELSIF p_by = 'admin' AND (v_task.id IS NULL OR v_task.status IN ('open', 'accepted')) THEN
      IF v_task.id IS NOT NULL THEN
        PERFORM public.helpr_task_close(v_task.id, 'cancelled', 'The sale was decided without a delivery');
      END IF;
      PERFORM public.declutter_delivery_refund(o.id, 'delivery_not_done');
    ELSE
      RAISE EXCEPTION 'delivery_not_done' USING ERRCODE = '55000',
        HINT = 'The Helpr has not picked the item up yet.';
    END IF;
  END IF;
  -- Seller delivery: the rate is the seller's, paid with the items.
  v_rate := CASE WHEN o.handover = 'seller_delivery' THEN o.delivery_cents ELSE 0 END;
  INSERT INTO public.declutter_handovers (order_id, code) VALUES (o.id, public.declutter_new_handover_code())
  ON CONFLICT (order_id) DO NOTHING;
  UPDATE public.declutter_handovers SET confirmed_at = now(), confirmed_by = p_by WHERE order_id = o.id AND confirmed_at IS NULL;
  UPDATE public.declutter_orders SET status = 'handed_over', close_reason = 'handed_over', handed_over_at = now(), closed_at = now()
   WHERE id = o.id AND status = 'paid';
  UPDATE public.declutter_items SET status = 'completed', updated_at = now()
   WHERE id IN (SELECT c.item_id FROM public.declutter_cart_items c WHERE c.order_id = o.id AND c.status = 'paid')
     AND status = 'sold';
  -- A free claim (20261027170717): no money is owed either way, so no payout row and no payout words.
  IF o.paid_with = 'free' THEN
    PERFORM public.declutter_notify(o.seller_id, 'payment', 'Handover done',
      -- CHANGED (Q4-34 DEC-496): the giver is asked for a review too.
      format('Thank you for giving away %s. It has a new home. Leave them a review.', public.declutter_order_items_named(o.id)),
      -- CHANGED (Q4-34 DEC-496 review): the giver's link opens this order's review sheet, as the buyer's does.
      format('/declutter?tab=selling&order=%s&review=1', o.id), o.buyer_id);
    PERFORM public.declutter_notify(o.buyer_id, 'payment', 'Enjoy your item',
      format('The handover of %s is done. Leave the giver a review.', public.declutter_order_items_named(o.id)),
      -- CHANGED (Q4-54 DEC-495): the notice opens this order's card with the review sheet up, not the bare Buying tab.
      format('/declutter?tab=buying&order=%s&review=1', o.id), o.seller_id);
    RETURN jsonb_build_object('result', 'handed_over', 'payout_id', NULL, 'by', p_by, 'free', true);
  END IF;
  -- Manager mode phase 2 (lead 11-01): the share comes off first (items + rate - share), then the fee debt and the
  -- setup fee from what is left, so the seller's row is never negative and a debt never reduces the manager's share.
  SELECT * INTO v_ms FROM public.declutter_order_manager_shares s WHERE s.order_id = o.id;
  v_share := public.declutter_manager_share_cents(o.id);
  v_debt := public.declutter_consume_fee_debt(o.seller_id, 'declutter_order_' || o.id::text, o.items_cents + v_rate - v_share);
  INSERT INTO public.declutter_payouts (order_id, seller_id, items_cents, delivery_cents, manager_share_cents, debt_cents, amount_cents, status)
  VALUES (o.id, o.seller_id, o.items_cents, v_rate, v_share, v_debt, o.items_cents + v_rate - v_share - v_debt,
          CASE WHEN o.items_cents + v_rate - v_share - v_debt = 0 THEN 'nothing_due' ELSE 'pending' END)
  ON CONFLICT (order_id) DO NOTHING
  RETURNING id INTO v_payout;
  -- The manager's own row: a SEPARATE transfer to their own payout account (declutter-money), never through the seller.
  IF v_payout IS NOT NULL AND v_ms.order_id IS NOT NULL AND v_ms.manager_id IS NOT NULL THEN
    INSERT INTO public.declutter_manager_payouts (order_id, seller_payout_id, grant_id, seller_id, manager_id, share_cents, amount_cents, status)
    VALUES (o.id, v_payout, v_ms.grant_id, o.seller_id, v_ms.manager_id, v_share, v_share,
            CASE WHEN v_share = 0 THEN 'nothing_due' ELSE 'pending' END)
    ON CONFLICT (order_id) DO NOTHING
    RETURNING id INTO v_mpay;
    IF v_mpay IS NOT NULL AND v_share > 0 THEN
      v_split := format('$%s sale · $%s to %s%s · $%s to you. ',
        to_char((o.items_cents + v_rate) / 100.0, 'FM999990.00'), to_char(v_share / 100.0, 'FM999990.00'),
        public.declutter_manager_first_name(v_ms.manager_id),
        CASE WHEN v_ms.share_type = 'percent' THEN ' (' || v_ms.share_pct::text || '%)' ELSE '' END,
        to_char((o.items_cents + v_rate - v_share) / 100.0, 'FM999990.00'));
      -- declutter_sales, by choice (declutterNoticeKinds): the manager's share is a sale notice, under the Declutter switch.
      PERFORM public.declutter_notify(v_ms.manager_id, 'declutter_sales', 'You earned a share',
        format('You earned $%s from %s''s sale of %s. ', to_char(v_share / 100.0, 'FM999990.00'),
               public.declutter_manager_first_name(o.seller_id), public.declutter_order_items_named(o.id)) ||
        CASE
          WHEN NOT EXISTS (SELECT 1 FROM public.profiles pr WHERE pr.user_id = v_ms.manager_id AND pr.stripe_account_id IS NOT NULL) THEN
            -- CHANGED (Q4-64 DEC-286): payout setup is on You › Money; Settings has no payouts row.
            'Next: add your bank in You › Money to get it. We send it as soon as you do and the sale is final.'
          WHEN p_by = 'admin' THEN 'It is on its way to your payout account.'
          ELSE 'We send it once the sale is final, 24 hours after the handover, unless the buyer asks for a refund.'
        END,
        -- CHANGED (Q4-64 DEC-286): a manager with no payout account is sent to You › Money, where the setup is.
        CASE WHEN NOT EXISTS (SELECT 1 FROM public.profiles pr WHERE pr.user_id = v_ms.manager_id AND pr.stripe_account_id IS NOT NULL)
             THEN '/profile?tab=earnings' ELSE '/declutter?tab=selling' END, o.seller_id);
    END IF;
  END IF;
  -- The words depend on what is due and whether the seller can be paid (lh-money-escrow review 2.1).
  -- 141d: the payout waits until the sale is final, 24 hours after the handover (an admin's decision is final at once).
  PERFORM public.declutter_notify(o.seller_id, 'payment', 'Handover done',
    format('The handover of %s is done. ', public.declutter_order_items_named(o.id)) || v_split ||
    CASE
      WHEN o.items_cents + v_rate - v_share - v_debt = 0 THEN
        format('This sale paid off the $%s you owed, so there is nothing to send.', to_char(v_debt / 100.0, 'FM999990.00'))
      -- CHANGED (owner 2026-11-20): no ID check before a Declutter payout, so no "Verify your ID to get paid".
      WHEN NOT EXISTS (SELECT 1 FROM public.profiles pr WHERE pr.user_id = o.seller_id AND pr.stripe_account_id IS NOT NULL) THEN
        -- CHANGED (Q4-64 DEC-286): payout setup is on You › Money; Settings has no payouts row.
        format(CASE WHEN p_by = 'admin' THEN 'Add your bank in You › Money to get your $%s. We send it as soon as you do.'
                    ELSE 'Add your bank in You › Money to get your $%s. We send it once the sale is final, 24 hours after the handover, unless the buyer asks for a refund.' END,
               to_char((o.items_cents + v_rate - v_share - v_debt) / 100.0, 'FM999990.00'))
      WHEN p_by = 'admin' THEN format('$%s is on its way to your payout account.', to_char((o.items_cents + v_rate - v_share - v_debt) / 100.0, 'FM999990.00'))
      ELSE format('We send your $%s once the sale is final, 24 hours after the handover, unless the buyer asks for a refund.',
                  to_char((o.items_cents + v_rate - v_share - v_debt) / 100.0, 'FM999990.00'))
    END
    -- CHANGED (Q4-34 DEC-496): the seller is asked for a review, as the buyer already is.
    || ' Leave the buyer a review.'
    -- CHANGED (owner 2026-11-20): no setup fee out of the payout and no ID sheet link.
    ,
    -- CHANGED (Q4-34 DEC-496 review): the seller's link opens this order's review sheet, as the buyer's does.
    format('/declutter?tab=selling&order=%s&review=1', o.id), o.buyer_id);
  -- 20261028232338: a caller that tells the buyer its own outcome (declutter_admin_decide_delivery_damage: refunded in full)
  -- names this order in declutter.no_enjoy_notice for its transaction, so the buyer never also reads "the sale is final".
  IF COALESCE(current_setting('declutter.no_enjoy_notice', true), '') IS DISTINCT FROM o.id::text THEN
  PERFORM public.declutter_notify(o.buyer_id, 'payment', 'Enjoy your item',
    format('The handover of %s is done', public.declutter_order_items_named(o.id)) ||
    CASE WHEN p_by = 'admin' THEN ' and the sale is final. Leave the seller a review.'
         ELSE '. If something is wrong with it, you can ask the seller for a refund within 24 hours. Leave the seller a review.' END
    || CASE WHEN public.declutter_delivery_tip_open(o.id) THEN ' You can add a tip for your Helpr in Buying.' ELSE '' END,
    -- CHANGED (Q4-54 DEC-495): the notice opens this order's card with the review sheet up, not the bare Buying tab.
    format('/declutter?tab=buying&order=%s&review=1', o.id), o.seller_id);
  END IF;
  RETURN jsonb_build_object('result', 'handed_over', 'payout_id', v_payout, 'by', p_by)
         || CASE WHEN v_task_out IS NOT NULL THEN jsonb_build_object('helpr_payout_id', v_task_out->'helpr_payout_id') ELSE '{}'::jsonb END;
END;
$function$;

-- expire_pending_direct_offers: restated from 20261217110050_direct_offer_lapse_tells_helpr.sql
CREATE OR REPLACE FUNCTION public.expire_pending_direct_offers()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_count integer;
BEGIN
  WITH expired AS (
    UPDATE public.jobs
       SET direct_offer_status = 'expired'
     WHERE direct_offer_status = 'pending'
       AND direct_offer_expires_at IS NOT NULL
       AND direct_offer_expires_at < now()
       -- Q1891: only an offer on a job still open lapses into "open to
       -- everyone". A cancelled job's offer is retired by the cancel itself.
       AND status::text = 'open'
       -- An unfunded offer was never shown to anyone, so it cannot lapse; its
       -- window starts when the money arrives (owner, 2026-10-17).
       AND public.job_payment_is_listed(payment_status)
    RETURNING id, customer_id, title, date_needed, date_window_end, start_time, offered_to_helper_id
  ), notified AS (
    INSERT INTO public.notifications (user_id, title, message, type, link)
    SELECT customer_id,
           'Direct offer expired',
           'Your offer for "' || title || '" was not accepted in time. The job is now open to everyone.',
           'job_updates',
           '/posts?job=' || id::text
      FROM expired
     WHERE customer_id IS NOT NULL
       -- Past the start cutoff the job is not "open to everyone" in any
       -- useful sense (money that landed late, delta review #3): it lapses
       -- quietly.
       AND (date_needed IS NULL
            OR public.job_offer_cutoff(COALESCE(date_window_end, date_needed), start_time) > now())
    RETURNING 1
  ), told AS (
    -- Q1185 (re-review should-fix C): a Helpr who said yes while their setup
    -- was unfinished hears the offer lapsed, with no strike, as a regular
    -- offer's Helpr does (expire_unanswered_offers). The statement's snapshot
    -- still holds the pending rows trg_jobs_clear_accept_pending removes.
    -- Setup can be done and the accept still not complete (the job's date
    -- passed, a block): the copy says which (final review #3).
    INSERT INTO public.notifications (user_id, title, message, type, link, job_id)
    SELECT p.helper_id,
           'You lost a job offer',
           CASE WHEN public.helper_accept_block_reason(p.helper_id) IS NOT NULL
                THEN 'The direct offer for "' || COALESCE(e.title, 'a job')
                       || '" expired before your bank was added and your ID check was done, so it went back to everyone. No strike. Finish both so you can accept the next offer.'
                ELSE 'The direct offer for "' || COALESCE(e.title, 'a job')
                       || '" expired before your accept could be completed, so it went back to everyone. No strike.'
           END,
           'expired',
           '/jobs?job=' || e.id::text,
           e.id
      FROM expired e
      JOIN public.job_accept_pending p ON p.job_id = e.id
    RETURNING 1
  ), told_plain AS (
    -- JOB-186 (audit 12-03): every other offered Helpr hears it too. job_accept_pending gets no rows while
    -- payout_after_hire is on for everyone, so the CTE above reached almost nobody and the offer vanished from the
    -- Helpr's list with no word, while a hire offer's Helpr is always told (expire_unanswered_offers).
    INSERT INTO public.notifications (user_id, title, message, type, link, job_id)
    SELECT e.offered_to_helper_id,
           'You lost a job offer',
           'The direct offer for "' || COALESCE(e.title, 'a job') || '" ran out of time before you accepted. No strike.',
           'expired',
           '/jobs/' || e.id::text,
           e.id
      FROM expired e
     WHERE e.offered_to_helper_id IS NOT NULL
       AND NOT EXISTS (SELECT 1 FROM public.job_accept_pending p
                        WHERE p.job_id = e.id AND p.helper_id = e.offered_to_helper_id)
    RETURNING 1
  )
  SELECT count(*) INTO v_count FROM expired;

  RETURN v_count;
END;
$function$
;

-- expire_unanswered_offers: restated from 20261217110110_q4_58_offer_closed_at_start.sql
CREATE OR REPLACE FUNCTION public.expire_unanswered_offers()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_job record;
  v_locked record;
  v_app_id uuid;
  v_count int := 0;
  v_setup_unfinished boolean;
  v_crew_setup_unfinished boolean;
  v_cap_ended boolean;
  v_too_late boolean;
  v_crew_cap boolean;
  v_crew_too_late boolean;
  v_slot record;
  v_cjob record;
  v_remaining int;
BEGIN
  -- Scan first WITHOUT a lock, then lock each candidate individually inside the
  -- loop. A cursor that carried its own FOR UPDATE would hold every row for the
  -- whole sweep, so one slow iteration blocks a helper trying to confirm an
  -- unrelated job; and the re-check below has to happen after the lock is
  -- granted either way.
  FOR v_job IN
    SELECT j.id, j.helper_id,
           -- Q1188: a seed job, or a seed/test Helpr (detect_stuck_payments'
           -- rule), logs a failure under the '-seed' source.
           (coalesce(j.is_seed, false) OR coalesce(hp.is_seed, false)) AS seed
      FROM public.jobs j
      LEFT JOIN public.profiles hp ON hp.user_id = j.helper_id
     WHERE j.status = 'accepted'
       AND j.helper_id IS NOT NULL
       AND j.response_deadline IS NOT NULL
       AND j.response_deadline < now()
       AND j.helper_confirmed_at IS NULL
  LOOP
    -- Q1188 (lh-authz-rls round 3 of Q1180, should-fix 2): each offer in its
    -- own subtransaction. accept_job_offer takes the Helpr's profile, then the
    -- job; this sweep holds the job when the strike ladder writes that
    -- profile. If Postgres picks this side of that deadlock (or anything else
    -- in one iteration fails), only this offer rolls back, it is logged with
    -- its job, and every other offer still expires. The next run retries it.
    BEGIN
      SELECT j.id, j.title, j.customer_id, j.helper_id, j.response_deadline, j.date_needed, j.start_time, j.payment_status
        INTO v_locked
        FROM public.jobs j
       WHERE j.id = v_job.id
         AND j.status = 'accepted'
         AND j.helper_id IS NOT NULL
         AND j.response_deadline IS NOT NULL
         AND j.response_deadline < now()
         AND j.helper_confirmed_at IS NULL
       FOR UPDATE SKIP LOCKED;

      IF NOT FOUND THEN
        CONTINUE;
      END IF;

      SELECT a.id INTO v_app_id
        FROM public.applications a
       WHERE a.job_id = v_locked.id
         AND a.helper_id = v_locked.helper_id
         AND a.status = 'accepted'
       LIMIT 1;

      -- Q1281 (owner, 2026-10-05): letting an offer run out is free, like
      -- declining it. Nothing is committed until the Helpr taps Accept, so
      -- this sweep files no strike. The two flags below only pick the
      -- Helpr's sentence: the answer-by was capped at the job's start
      -- (20261005184940), or their Stripe setup was unfinished / their
      -- Accept was still waiting on it (Q1180).
      v_cap_ended := v_locked.response_deadline >= public.job_offer_cutoff(v_locked.date_needed, v_locked.start_time);
      -- Q1889: accept_application's own rule. Past it, nobody else can be hired for this start.
      v_too_late := public.job_offer_cutoff(v_locked.date_needed, v_locked.start_time) <= now() + interval '15 minutes';
      v_setup_unfinished := public.helper_accept_block_reason(v_locked.helper_id) IS NOT NULL
        OR EXISTS (SELECT 1 FROM public.job_accept_pending p
                    WHERE p.job_id = v_locked.id AND p.helper_id = v_locked.helper_id);

      IF v_app_id IS NOT NULL THEN
        -- Q1207: say why it closed, or the Helpr reads "You weren't picked".
        UPDATE public.applications
           SET status = 'rejected', closed_reason = 'offer_expired'
         WHERE id = v_app_id;
      END IF;

      UPDATE public.jobs
         SET status = 'open',
             helper_id = NULL,
             response_deadline = NULL
       WHERE id = v_locked.id;

      -- Both sides are told, because both sides were waiting on this.
      -- A failed payment (the card hold could not be charged): the Helpr did nothing wrong, often
      -- tapped Accept, and the job is off the list until the poster pays again, so neither
      -- "didn't answer" nor "open to everyone" would be true (job 02a6e1b5, 2026-10-30).
      INSERT INTO public.notifications (user_id, title, message, type, link, job_id)
      VALUES (
        v_locked.customer_id,
        CASE WHEN v_locked.payment_status = 'failed'
             THEN 'Offer expired — payment needed'
             WHEN v_too_late
             THEN 'Offer expired'
             ELSE 'Offer expired — job reopened' END,
        CASE WHEN v_locked.payment_status = 'failed'
             THEN 'Your payment for "' || COALESCE(v_locked.title, 'your job')
                    || '" didn''t go through before the offer ran out, so nobody was hired. Open the job to pay again.'
             -- CHANGED (FTU-0243): the too-late notice says what to do and what happens to the money. Pick a new
             -- date: EditJobDialog moves an open job with no Helpr. Otherwise auto-expire-jobs closes it once its start
             -- passes; a held card is never charged (its notice says "Your card was not charged"), and a paid job's
             -- refund notice from void-cancelled-payments states the amounts.
             WHEN v_too_late
             THEN 'Your Helpr didn''t answer in time for "' || COALESCE(v_locked.title, 'your job')
                    || '", and it''s too late to hire someone else for that time. Pick a new date to keep it. Otherwise it closes once the start time passes'
                    || CASE WHEN v_locked.payment_status = 'held'
                            THEN ', and your card isn''t charged.'
                            WHEN v_locked.payment_status IN ('escrow', 'payout_pending', 'released')
                            THEN ', and you''ll get a notice with what comes back to you.'
                            ELSE '.' END
             ELSE 'Your Helpr didn''t answer in time for "' || COALESCE(v_locked.title, 'your job')
                    || '". It''s open to everyone again, so you can pick somebody else.'
        END,
        'job_updates',
        '/posts?job=' || v_locked.id::text,
        v_locked.id
      );

      INSERT INTO public.notifications (user_id, title, message, type, link, job_id)
      VALUES (
        v_locked.helper_id,
        'You lost a job offer',
        'The deadline passed on "' || COALESCE(v_locked.title, 'a job')
          || CASE WHEN v_cap_ended
               -- CHANGED (JOB-181): nothing reopens at the start, so the offer closed.
               THEN '" when the job started, so the offer closed. No strike.'
               WHEN v_locked.payment_status = 'failed'
               THEN '" while it was waiting on payment from the person who posted it, so the offer closed. No strike.'
               WHEN v_setup_unfinished
               THEN '" before your bank was added and your ID check was done, so it went back to everyone. No strike. Finish both so you can accept the next offer.'
               ELSE '" and it went back to everyone. No strike.'
             END,
        'expired',
        '/jobs?job=' || v_locked.id::text,
        v_locked.id
      );

      v_count := v_count + 1;
    EXCEPTION WHEN OTHERS THEN
      -- A seed/E2E offer logs under the '-seed' source, which
      -- error_log_is_seed() keeps out of Slack and the alert ledger.
      INSERT INTO public.error_logs (severity, message, tags, context)
      VALUES (
        CASE WHEN v_job.seed THEN 'info' ELSE 'error' END,
        'unanswered offer expiry failed',
        jsonb_build_object('source', 'expire_unanswered_offers' || CASE WHEN v_job.seed THEN '-seed' ELSE '' END,
                           'seed', v_job.seed, 'job_id', v_job.id::text),
        jsonb_build_object('job_id', v_job.id, 'helper_id', v_job.helper_id, 'err', SQLERRM, 'sqlstate', SQLSTATE)
      );
    END;
  END LOOP;

  -- ── THE CREW PASS (Q729, owner 2026-10-05) ───────────────────────────────
  -- A crew has no lead, so its members are found on the roster. Each member
  -- whose own reply deadline passed unconfirmed loses the spot, exactly as a
  -- single offer expires: no strike (Q1281), application closed as
  -- offer_expired, both sides told; the spot reopens (a full crew goes back
  -- to open). No fee: nothing was committed.
  FOR v_slot IN
    SELECT g.id AS slot_id, g.job_id, g.helper_id,
           g.response_deadline, j.date_needed, j.start_time,
           (j.is_seed IS TRUE OR hp.is_seed IS TRUE) AS seed
      FROM public.group_job_helpers g
      JOIN public.jobs j ON j.id = g.job_id
      LEFT JOIN public.profiles hp ON hp.user_id = g.helper_id
     WHERE j.is_group_job IS TRUE
       -- 'in_progress' (Q1378 money review, 2026-10-05): a member who already
       -- arrived starts the crew, and an unconfirmed spot on it must still
       -- expire, or it holds a share nobody will work.
       AND j.status IN ('open', 'accepted', 'in_progress')
       AND g.helper_id IS NOT NULL
       AND g.helper_confirmed_at IS NULL
       AND g.response_deadline IS NOT NULL
       AND g.response_deadline < now()
  LOOP
    BEGIN
      SELECT j.id, j.title, j.customer_id, j.status::text AS status, j.helpers_needed, j.payment_status
        INTO v_cjob
        FROM public.jobs j
       WHERE j.id = v_slot.job_id
         AND j.is_group_job IS TRUE
         AND j.status IN ('open', 'accepted', 'in_progress')
       FOR UPDATE SKIP LOCKED;
      IF NOT FOUND THEN
        CONTINUE;
      END IF;
      -- Re-checked under the job's lock: a confirm that landed first wins.
      PERFORM 1
        FROM public.group_job_helpers g
       WHERE g.id = v_slot.slot_id
         AND g.helper_confirmed_at IS NULL
         AND g.response_deadline IS NOT NULL
         AND g.response_deadline < now()
       FOR UPDATE;
      IF NOT FOUND THEN
        CONTINUE;
      END IF;

      -- Q1281: no strike here either; the flags only pick the sentence.
      v_crew_cap := v_slot.response_deadline >= public.job_offer_cutoff(v_slot.date_needed, v_slot.start_time);
      -- Q1889: the same cutoff rule as the single offer; past it, nobody can fill the spot.
      v_crew_too_late := public.job_offer_cutoff(v_slot.date_needed, v_slot.start_time) <= now() + interval '15 minutes';
      v_crew_setup_unfinished := public.helper_accept_block_reason(v_slot.helper_id) IS NOT NULL
        OR EXISTS (SELECT 1 FROM public.job_accept_pending p
                    WHERE p.job_id = v_cjob.id AND p.helper_id = v_slot.helper_id);

      UPDATE public.applications
         SET status = 'rejected', closed_reason = 'offer_expired'
       WHERE job_id = v_cjob.id AND helper_id = v_slot.helper_id AND status = 'accepted';

      DELETE FROM public.group_job_helpers WHERE id = v_slot.slot_id;

      SELECT count(*) INTO v_remaining FROM public.group_job_helpers g WHERE g.job_id = v_cjob.id;
      -- Q1378 (owner 2026-10-05): the rest of the crew carries on; only a
      -- crew with nobody left reopens (see helper_cancel_booking).
      IF v_cjob.status = 'accepted' AND v_remaining = 0 THEN
        UPDATE public.jobs SET status = 'open' WHERE id = v_cjob.id;
      END IF;

      INSERT INTO public.notifications (user_id, title, message, type, link, job_id)
      VALUES (
        v_cjob.customer_id,
        CASE WHEN v_cjob.payment_status = 'failed'
             THEN 'Offer expired — payment needed'
             WHEN v_crew_too_late
             THEN 'Offer expired'
             ELSE 'Offer expired — spot reopened' END,
        CASE WHEN v_cjob.payment_status = 'failed'
             THEN 'Your payment for "' || COALESCE(v_cjob.title, 'your job')
                    || '" didn''t go through before a Helpr''s offer ran out, so they weren''t confirmed. Open the job to pay again'
             -- Q2331 (owner 2026-11-03): say who, "Bea T. didn't answer in time"; the role words only for a blank name.
             ELSE public.member_display_name((SELECT p.full_name FROM public.profiles p WHERE p.user_id = v_slot.helper_id), 'A Helpr you picked')
                    || ' didn''t answer in time for "' || COALESCE(v_cjob.title, 'your job') END
          || CASE WHEN v_cjob.payment_status = 'failed' THEN '.'
               WHEN v_cjob.status = 'in_progress' AND v_remaining > 0
               THEN '". The rest of your crew is still on, and that spot''s share is refunded to you once the job is done.'
               WHEN v_crew_too_late AND v_remaining > 0
               THEN '". The rest of your crew is still on. It''s now too late to fill that spot for that time, so that spot''s share is refunded to you once the job is done.'
               WHEN v_crew_too_late
               THEN '". It''s now too late to fill that spot for that time.'
               WHEN v_cjob.status = 'accepted' AND v_remaining > 0
               THEN '". The rest of your crew is still on. You can hire someone from your applicants for the open spot before it starts; if it stays empty, that spot''s share is refunded to you once the job is done.'
               ELSE '". Their spot is open to everyone again, so you can pick somebody else.'
             END,
        'job_updates',
        '/posts?job=' || v_cjob.id::text,
        v_cjob.id
      );

      INSERT INTO public.notifications (user_id, title, message, type, link, job_id)
      VALUES (
        v_slot.helper_id,
        'You lost a job offer',
        'The deadline passed on "' || COALESCE(v_cjob.title, 'a job')
          || CASE WHEN v_crew_cap
               THEN '" when the job started, so you lost your spot. No strike.'
               WHEN v_cjob.payment_status = 'failed'
               THEN '" while it was waiting on payment from the person who posted it, so you lost your spot. No strike.'
               WHEN v_crew_setup_unfinished
               THEN '" before your bank was added and your ID check was done, so you lost your spot. No strike. Finish both so you can accept the next offer.'
               ELSE '" and you lost your spot. No strike.'
             END,
        'expired',
        '/jobs?job=' || v_cjob.id::text,
        v_cjob.id
      );

      v_count := v_count + 1;
    EXCEPTION WHEN OTHERS THEN
      INSERT INTO public.error_logs (severity, message, tags, context)
      VALUES (
        CASE WHEN v_slot.seed THEN 'info' ELSE 'error' END,
        'unanswered crew spot expiry failed',
        jsonb_build_object('source', 'expire_unanswered_offers' || CASE WHEN v_slot.seed THEN '-seed' ELSE '' END,
                           'seed', v_slot.seed, 'job_id', v_slot.job_id::text),
        jsonb_build_object('job_id', v_slot.job_id, 'helper_id', v_slot.helper_id, 'err', SQLERRM, 'sqlstate', SQLSTATE)
      );
    END;
  END LOOP;

  RETURN v_count;
END;
$function$
;

-- helpr_task_confirm: restated from 20261211060100_q4_78_delivery_done_says_you_money.sql
CREATE OR REPLACE FUNCTION public.helpr_task_confirm(p_task uuid, p_by text, p_actor uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  t public.helpr_tasks;
  v_payout uuid;
  v_amount integer;
  v_debt integer := 0;
BEGIN
  SELECT * INTO t FROM public.helpr_tasks WHERE id = p_task;
  IF t.status = 'confirmed' THEN
    RETURN jsonb_build_object('result', 'already_confirmed');
  END IF;
  IF t.status NOT IN ('picked_up', 'delivered') THEN
    RAISE EXCEPTION 'delivery_not_done' USING ERRCODE = '55000',
      HINT = 'The Helpr has not picked the item up yet.';
  END IF;
  IF p_by IS NULL OR p_by NOT IN ('customer', 'auto', 'admin') THEN
    RAISE EXCEPTION 'invalid_method' USING ERRCODE = '22023';
  END IF;
  IF p_by <> 'admin' AND public.helpr_task_source_held(t.source_kind, t.source_id) THEN
    RAISE EXCEPTION 'problem_open' USING ERRCODE = '55000',
      HINT = 'A problem was reported. Our team decides before anyone is paid.';
  END IF;
  UPDATE public.helpr_tasks
     SET status = 'confirmed', confirmed_at = now(), confirmed_by = p_by, closed_at = now(), updated_at = now()
   WHERE id = t.id AND status IN ('picked_up', 'delivered');
  v_amount := public.helpr_payout_round_down_cents(t.pay_cents - t.fee_cents);
  -- CHANGED (BUY-36): a card fee the Helpr owes (declutter_seller_fee_debts, reason helpr_fault) comes off this payout.
  -- Capped (money review 10-31, the Jobs helprFaultFeeCapCents rule): the raises are sent whole from their own charges
  -- (helprPayoutParts throws when the order part goes below 0), so the take leaves the order part at $1 or more; the
  -- rest of the debt waits for the next payout.
  IF t.helpr_id IS NOT NULL AND v_amount > 0 THEN
    v_debt := public.declutter_consume_fee_debt(t.helpr_id, 'helpr_task_' || t.id::text,
      greatest(0, v_amount - COALESCE(t.raised_cents, 0) - 100));
  END IF;
  v_amount := v_amount - v_debt;
  INSERT INTO public.helpr_task_payouts (task_id, helpr_id, pay_cents, fee_cents, debt_cents, amount_cents, status)
  VALUES (t.id, t.helpr_id, t.pay_cents, t.fee_cents, v_debt, v_amount,
          CASE WHEN v_amount = 0 THEN 'nothing_due' ELSE 'pending' END)
  ON CONFLICT (task_id) DO NOTHING
  RETURNING id INTO v_payout;
  PERFORM public.helpr_task_log(t.id, 'confirmed', p_actor, p_by);
  PERFORM public.declutter_notify(t.helpr_id, 'payment', 'Delivery done',
    CASE WHEN NOT EXISTS (SELECT 1 FROM public.profiles pr WHERE pr.user_id = t.helpr_id AND pr.stripe_account_id IS NOT NULL)
         -- CHANGED (Q4-78 review, FTU-0978): the screen is named You > Money (DEC-286, 20261211001000), not Earnings.
         THEN format('"%s" is delivered. Add your bank in You › Money to get your $%s. We send it as soon as you do.',
                     t.title, to_char(v_amount / 100.0, 'FM999990.00'))
         ELSE format('"%s" is delivered. $%s is on its way to your payout account.', t.title, to_char(v_amount / 100.0, 'FM999990.00')) END,
    -- CHANGED (FTU-0978): with no payout account the notice opens payout setup (You > Money); paid stays on Deliver.
    CASE WHEN NOT EXISTS (SELECT 1 FROM public.profiles pr WHERE pr.user_id = t.helpr_id AND pr.stripe_account_id IS NOT NULL)
         THEN '/profile?tab=payment' ELSE '/declutter?tab=deliver' END, t.customer_id);
  RETURN jsonb_build_object('result', 'confirmed', 'helpr_payout_id', v_payout, 'by', p_by);
END;
$function$;

-- helpr_task_tip_paid: restated from 20261028014848_helpr_task_tips.sql
CREATE OR REPLACE FUNCTION public.helpr_task_tip_paid(p_tip_id uuid, p_session_id text, p_payment_intent_id text, p_charged_cents integer)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  r public.helpr_task_tips;
  v_name text;
  v_attached boolean;
  v_has_account boolean;
BEGIN
  SELECT * INTO r FROM public.helpr_task_tips WHERE id = p_tip_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('result', 'unknown');
  END IF;
  IF r.stripe_session_id IS NOT NULL AND r.stripe_session_id IS DISTINCT FROM p_session_id THEN
    RETURN jsonb_build_object('result', 'session_mismatch', 'tip_id', r.id);
  END IF;
  v_attached := NOT r.held OR EXISTS (SELECT 1 FROM public.helpr_task_payouts p
                                        WHERE p.task_id = r.task_id AND p.status IN ('pending', 'failed', 'held_for_review'));
  IF r.payment_status = 'paid' THEN
    RETURN jsonb_build_object('result', 'already', 'tip_id', r.id, 'helpr_id', r.helpr_id, 'tip_cents', r.tip_cents,
      'held', r.held, 'attached', v_attached OR r.payout_transfer_id IS NOT NULL);
  END IF;
  UPDATE public.helpr_task_tips
     SET payment_status = 'paid', paid_at = now(), stripe_session_id = p_session_id,
         stripe_payment_intent_id = p_payment_intent_id, charged_cents = p_charged_cents
   WHERE id = r.id;
  -- Owner 2026-10-21: say who, as "First L."; the Helpr receives the whole tip.
  SELECT public.member_display_name(p.full_name, 'Someone') INTO v_name FROM public.profiles p WHERE p.user_id = r.tipper_id;
  v_has_account := EXISTS (SELECT 1 FROM public.profiles pr WHERE pr.user_id = r.helpr_id AND pr.stripe_account_id IS NOT NULL);
  PERFORM public.declutter_notify(r.helpr_id, 'payment', 'You received a tip!',
    CASE WHEN NOT r.held
         THEN format('%s tipped you $%s for a delivery. Thanks for the great work!', COALESCE(v_name, 'Someone'), to_char(r.tip_cents / 100.0, 'FM999990.00'))
         WHEN NOT v_attached
         THEN format('%s tipped you $%s for a delivery. We will send it to you.', COALESCE(v_name, 'Someone'), to_char(r.tip_cents / 100.0, 'FM999990.00'))
         WHEN NOT v_has_account
         THEN format('%s tipped you $%s for a delivery. Add your bank in Settings to get it with your delivery pay.', COALESCE(v_name, 'Someone'), to_char(r.tip_cents / 100.0, 'FM999990.00'))
         ELSE format('%s tipped you $%s for a delivery. It comes with your delivery pay.', COALESCE(v_name, 'Someone'), to_char(r.tip_cents / 100.0, 'FM999990.00')) END,
    '/declutter?view=deliver', r.tipper_id);
  RETURN jsonb_build_object('result', 'paid', 'tip_id', r.id, 'helpr_id', r.helpr_id, 'tip_cents', r.tip_cents,
    'held', r.held, 'attached', v_attached);
END;
$fn$;

-- shop_complete_handover: restated from 20261221210904_shops_notices_name_and_open_the_order.sql
CREATE OR REPLACE FUNCTION public.shop_complete_handover(p_order_id uuid, p_how text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  o public.shop_orders;
  v_debt integer;
  v_payout uuid;
  v_send integer;
  v_setup_fee integer := 0;
  v_fee_later integer := 0;
  -- NEW (SHO-251): the order's Helpr task, when a Helpr delivers it.
  v_task public.helpr_tasks;
  -- NEW (SHO-450/SHO-452): an admin finished an order whose problem report was open.
  v_reported boolean := false;
BEGIN
  -- Never 'shop': the shop cannot complete its own order (owner 2026-10-18 ~21:00Z).
  IF p_how IS NULL OR p_how NOT IN ('buyer', 'auto', 'admin') THEN
    RAISE EXCEPTION 'invalid_method' USING ERRCODE = '22023';
  END IF;
  SELECT * INTO o FROM public.shop_orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'order_not_found' USING ERRCODE = 'P0002';
  END IF;
  IF o.status = 'handed_over' THEN
    RETURN jsonb_build_object('result', 'already_handed_over', 'order_id', o.id);
  END IF;
  IF o.status <> 'accepted' OR o.captured_at IS NULL THEN
    RAISE EXCEPTION 'order_not_charged_yet' USING ERRCODE = '55000',
      HINT = 'This order is not charged yet, so it cannot be handed over.';
  END IF;
  -- CHANGED (digital, owner 11-08): a download is final 72 hours after its charge (the sweep, 'auto'), or by an admin.
  -- The buyer's "I got it" and the shop's taps do not apply to a file.
  IF o.is_digital AND p_how = 'buyer' THEN
    RAISE EXCEPTION 'digital_no_pickup' USING ERRCODE = '55000', HINT = 'A download has no pickup to confirm.';
  END IF;
  IF o.is_digital AND p_how = 'auto' AND o.captured_at + interval '72 hours' > now() THEN
    RAISE EXCEPTION 'too_soon' USING ERRCODE = '55000', HINT = 'A download is paid out 72 hours after the sale.';
  END IF;
  IF p_how <> 'admin' AND EXISTS (SELECT 1 FROM public.shop_handovers h WHERE h.order_id = o.id AND h.problem_at IS NOT NULL) THEN
    RAISE EXCEPTION 'problem_open' USING ERRCODE = '55000',
      HINT = 'A problem was reported on this order. Our team decides before anyone is paid.';
  END IF;
  -- NEW (SHO-251, 20261203155644): a Helpr delivery closes its task with the order, Declutter's block from
  -- declutter_complete_handover (20261120184430) as it is: a Helpr who picked it up or dropped it off is confirmed and
  -- paid (helpr_task_confirm writes the one helpr_task_payouts row); an admin decision on a delivery nobody made
  -- cancels the task and gives the delivery price back; anything else is refused, never a paid order with a Helpr
  -- still on the way.
  IF o.fulfillment = 'helpr_delivers' AND o.helpr_unfilled_at IS NULL THEN
    SELECT * INTO v_task FROM public.helpr_tasks
     WHERE source_kind = 'shop_delivery' AND source_id = o.id FOR UPDATE;
    IF v_task.status IN ('picked_up', 'delivered') THEN
      -- NEW (SHO-251 review): the clock finishes a Helpr delivery only 24 hours after the drop-off, the buyer's
      -- promised window to report a problem (helpr_task_sweep's own rule). Not dropped off yet: the money stays held
      -- (BUY-37, "Nobody taps at all: hold the money"). shop_handover_sweep no longer calls here for a Helpr delivery
      -- (below), so this is the backstop for any other 'auto' caller.
      IF p_how = 'auto' AND v_task.status = 'picked_up' THEN
        RAISE EXCEPTION 'delivery_not_done' USING ERRCODE = '55000',
          HINT = 'The Helpr has not dropped the order off yet.';
      END IF;
      IF p_how = 'auto' AND (v_task.delivered_at IS NULL OR v_task.delivered_at + interval '24 hours' > now()) THEN
        RAISE EXCEPTION 'too_soon' USING ERRCODE = '55000',
          HINT = 'A Helpr delivery is final 24 hours after the drop-off.';
      END IF;
      PERFORM public.helpr_task_confirm(v_task.id,
        CASE p_how WHEN 'buyer' THEN 'customer' WHEN 'admin' THEN 'admin' ELSE 'auto' END, NULL);
    -- BUY-36: or the buyer collected it from a Helpr who couldn't finish (helpr_task_customer_confirm failed the task,
    -- unpaid, and gave the delivery price back); or an admin's decision that failed the task itself.
    ELSIF v_task.status = 'confirmed' OR (p_how = 'admin' AND v_task.status = 'failed')
          OR (v_task.status = 'failed' AND v_task.stuck_stage = 'collecting') THEN
      NULL;
    ELSIF p_how = 'admin' AND (v_task.id IS NULL OR v_task.status IN ('open', 'accepted')) THEN
      IF v_task.id IS NOT NULL THEN
        PERFORM public.helpr_task_close(v_task.id, 'cancelled', 'The order was decided without a delivery');
      END IF;
      IF public.shop_delivery_reserved_cents(o.id) = 0 THEN
        PERFORM public.shop_delivery_refund(o.id, 'delivery_not_done');
        PERFORM public.declutter_notify(o.buyer_id, 'payment', 'Delivery money coming back',
          format('No Helpr delivered your order, so the $%s you paid for delivery is coming back to your card.',
                 to_char(o.delivery_cents / 100.0, 'FM999990.00')),
          '/shops/orders?order=' || o.id::text, o.seller_id);
      END IF;
    ELSE
      RAISE EXCEPTION 'delivery_not_done' USING ERRCODE = '55000',
        HINT = 'The Helpr has not picked the order up yet.';
    END IF;
  END IF;
  INSERT INTO public.shop_handovers (order_id) VALUES (o.id) ON CONFLICT (order_id) DO NOTHING;
  UPDATE public.shop_handovers SET confirmed_at = now(), confirmed_how = p_how WHERE order_id = o.id AND confirmed_at IS NULL;
  UPDATE public.shop_orders
     SET status = 'handed_over', close_reason = 'handed_over', handed_over_at = now(), closed_at = now()
   WHERE id = o.id AND status = 'accepted';
  -- Delivery (20261106180902, 20261106194913): the shop is paid its items, and its own delivery fee only when IT
  -- delivered (shop_delivers); a Helpr's pay comes from helpr_task_payouts. shop_payouts.items_cents carries what
  -- the shop is owed, so shop_payouts_amount (amount = items - debt) is unchanged.
  -- The seller's card-fee debt (Declutter and Shops share one ledger) comes out first.
  v_debt := public.declutter_consume_fee_debt(o.seller_id, 'shop_order_' || o.id::text, (o.items_cents + CASE WHEN o.fulfillment = 'shop_delivers' THEN o.delivery_cents ELSE 0 END));
  INSERT INTO public.shop_payouts (order_id, items_cents, debt_cents, amount_cents, status, next_attempt_at)
  VALUES (o.id, (o.items_cents + CASE WHEN o.fulfillment = 'shop_delivers' THEN o.delivery_cents ELSE 0 END), v_debt, (o.items_cents + CASE WHEN o.fulfillment = 'shop_delivers' THEN o.delivery_cents ELSE 0 END) - v_debt,
          CASE WHEN (o.items_cents + CASE WHEN o.fulfillment = 'shop_delivers' THEN o.delivery_cents ELSE 0 END) - v_debt = 0 THEN 'nothing_due' ELSE 'pending' END,
          now())
  ON CONFLICT (order_id) DO NOTHING
  RETURNING id INTO v_payout;
  -- The clock finishing an order is not a pickup anybody saw: say so (money review of 201265b4c).
  -- S011 (Shops audit 11-12): the amount the payout will really send. The one-time setup fee comes out of the first
  -- payout (shop_payout_take_setup_fee: same amount and same "never under $1" skip).
  v_send := (o.items_cents + CASE WHEN o.fulfillment = 'shop_delivers' THEN o.delivery_cents ELSE 0 END) - v_debt;
  IF v_send > 0 THEN
    v_setup_fee := COALESCE(public.declutter_setup_fee_from_payout_cents(o.seller_id), 0);
    IF v_setup_fee <= 0 OR v_send - v_setup_fee < 100
       OR EXISTS (SELECT 1 FROM public.profiles pr WHERE pr.user_id = o.seller_id AND pr.onboarding_fee_paid IS TRUE) THEN
      v_setup_fee := 0;
    END IF;
    -- NEW (S011 money note, 20261112093000): another unsent payout of this account (a shop order, a Declutter sale or a
    -- Helpr task) may be sent first and take the fee, so this notice does not subtract it; it says which payout pays it.
    IF v_setup_fee > 0 AND public.setup_fee_other_payout_first(o.seller_id, v_payout, v_setup_fee) THEN
      v_fee_later := v_setup_fee;
      v_setup_fee := 0;
    END IF;
  END IF;
  PERFORM public.declutter_notify(o.seller_id, 'payment', CASE WHEN o.is_digital THEN 'Download sale final' WHEN p_how = 'buyer' AND public.shop_order_is_service(o.id) THEN 'Order done' WHEN p_how = 'buyer' THEN 'Order picked up' ELSE 'Order finished' END,
    CASE
      WHEN v_send = 0 THEN
        format('This order paid off the $%s card cost you owed, so there is nothing to send.', to_char(v_debt / 100.0, 'FM999990.00'))
      -- CHANGED (SHO-071): "on its way" only when Stripe has turned payouts on for the account. An account that was
      -- started and never finished, or that Stripe refused, has an id but cannot be paid (declutter-money defers it),
      -- so it reads the setup words too.
      WHEN NOT EXISTS (SELECT 1 FROM public.profiles pr WHERE pr.user_id = o.seller_id AND pr.stripe_payouts_enabled IS TRUE) THEN
        format('Add your bank in You › Money to get your $%s. We send it as soon as you do.', to_char((v_send - v_setup_fee) / 100.0, 'FM999990.00'))
          || public.setup_fee_later_words(v_fee_later)
      -- CHANGED (owner 2026-11-20): no ID check for Shops, so a shop's payout never waits on it and the
      -- "Verify your ID in Settings" branch is gone.
      -- CHANGED (SHO-286): owed, not "on its way": nothing is sent yet (holds and the money job's turn may still
      -- apply); "Payment sent" says when it really goes out.
      ELSE format('$%s is owed to you%s. We send it to your payout account shortly.', to_char((v_send - v_setup_fee) / 100.0, 'FM999990.00'),
        CASE
          WHEN v_debt > 0 AND v_setup_fee > 0 THEN format(' ($%s card cost you owed and the one-time $%s setup fee were taken out)',
                                                           to_char(v_debt / 100.0, 'FM999990.00'), to_char(v_setup_fee / 100.0, 'FM999990.00'))
          WHEN v_debt > 0 THEN format(' ($%s card cost you owed was taken out)', to_char(v_debt / 100.0, 'FM999990.00'))
          WHEN v_setup_fee > 0 THEN format(' (the one-time $%s setup fee was taken out)', to_char(v_setup_fee / 100.0, 'FM999990.00'))
          ELSE ''
        END) || public.setup_fee_later_words(v_fee_later)
    END,
    -- CHANGED (SHO-071): the setup words open the payout screen (the Shop tab has no payout setting of its own).
    CASE WHEN v_send > 0 AND NOT EXISTS (SELECT 1 FROM public.profiles pr WHERE pr.user_id = o.seller_id AND pr.stripe_payouts_enabled IS TRUE)
         THEN '/profile?tab=payment' ELSE '/shops/dashboard?order=' || o.id::text END, o.buyer_id);
  -- CHANGED (digital): the buyer already has the download (told at the charge); nothing more to say.
  IF o.is_digital THEN
    RETURN jsonb_build_object('result', 'handed_over', 'order_id', o.id, 'payout_id', v_payout, 'by', p_how);
  END IF;
  -- NEW (SHO-450/SHO-452): an admin who decides an open problem for the shop says so to the buyer: their report was
  -- looked at, which order, and where to go if something is still wrong (the admin's own note stays in the audit log).
  v_reported := p_how = 'admin' AND EXISTS (SELECT 1 FROM public.shop_handovers h WHERE h.order_id = o.id AND h.problem_at IS NOT NULL);
  PERFORM public.declutter_notify(o.buyer_id, 'payment', CASE WHEN p_how = 'buyer' THEN 'Enjoy your order' WHEN v_reported THEN 'We looked into your report' ELSE 'Order finished' END,
    CASE p_how
      -- S017 (Shops audit 11-12): a service is done, a delivery delivered; a Helpr delivery confirms 24 h after delivered_at.
      WHEN 'buyer' THEN CASE
        WHEN public.shop_order_is_service(o.id) THEN 'The work is done and the order is final. Thank you for buying local.'
        WHEN o.fulfillment IN ('shop_delivers', 'helpr_delivers') THEN 'The delivery is done and the order is final. Thank you for buying local.'
        ELSE 'The pickup is done and the order is final. Thank you for buying local.' END
      -- H5: the clock only runs after the shop said it was handed over (or left out with a photo).
      WHEN 'auto' THEN CASE
        WHEN public.shop_order_is_service(o.id) THEN 'Nobody reported a problem in the 48 hours after the shop marked the work done, so the order is final and the shop is paid.'
        WHEN o.fulfillment = 'helpr_delivers' AND o.helpr_unfilled_at IS NULL THEN 'Nobody reported a problem in the 24 hours after your Helpr delivered the order, so the order is final and the shop is paid.'
        WHEN o.fulfillment = 'shop_delivers' THEN 'Nobody reported a problem in the 48 hours after the shop said your order was delivered, so the order is final and the shop is paid.'
        -- CHANGED (SHO-280): a left-out order's clock runs from the shop's ready photo (shop_handover_sweep), not a tap.
        WHEN o.handover_mode = 'porch' THEN 'Nobody reported a problem in the 48 hours after the shop''s ready photo, so the order is final and the shop is paid.'
        ELSE 'Nobody reported a problem in the 48 hours after the shop said your order was handed over, so the order is final and the shop is paid.' END
      -- CHANGED (SHO-450/SHO-452): with a report open, the buyer reads that it was looked into, for which order.
      ELSE CASE WHEN v_reported
        THEN format('We looked into the problem reported on your %s order from "%s" and paid the shop. If something is still wrong, contact Louisiana Helpr support.',
                    to_char(o.ready_date, 'Dy, Mon FMDD'),
                    COALESCE((SELECT sh.name FROM public.shops sh WHERE sh.id = o.shop_id), 'the shop'))
        ELSE 'Louisiana Helpr finished this order, and the shop is paid.' END
    END,
    '/shops/orders?order=' || o.id::text, o.seller_id);
  RETURN jsonb_build_object('result', 'handed_over', 'order_id', o.id, 'payout_id', v_payout, 'by', p_how);
END;
$function$;

-- payout_payee_wait_seen: restated from 20261203231748_payout_notices_say_what_happened.sql
CREATE OR REPLACE FUNCTION public.payout_payee_wait_seen(p_kind text, p_payout_id uuid, p_payee uuid, p_amount_cents integer,
  p_category text, p_reason text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  w public.payout_payee_waits;
  v_page boolean := false;
  v_remind boolean := false;
  v_quiet boolean;
  v_bound interval;
  v_amount text := to_char(COALESCE(p_amount_cents, 0) / 100.0, 'FM999999990.00');
  v_cleared boolean := false;
BEGIN
  IF p_kind IS NULL OR p_kind NOT IN ('declutter', 'helpr_task', 'shop', 'declutter_refund', 'delivery_refund', 'declutter_manager') OR p_payout_id IS NULL
     OR p_category IS NULL OR p_category NOT IN ('no_account', 'setup_unfinished', 'under_review', 'rejected', 'unusable',
       'payee_deleted', 'mixed_parties', 'banned', 'data_defect', 'transient', 'record_failed', 'unreadable', 'held', 'ban_review',
       'suspended', 'needs_reconcile', 'identity') THEN
    RAISE EXCEPTION 'invalid_wait' USING ERRCODE = '22023';
  END IF;
  INSERT INTO public.payout_payee_waits (payout_kind, payout_id, payee_id, category, last_reason)
  VALUES (p_kind, p_payout_id, p_payee, p_category, left(p_category || COALESCE(': ' || NULLIF(btrim(p_reason), ''), ''), 200))
  ON CONFLICT (payout_kind, payout_id) DO UPDATE
    SET last_checked_at = now(), last_reason = EXCLUDED.last_reason, payee_id = EXCLUDED.payee_id, category = EXCLUDED.category
  RETURNING * INTO w;
  -- The payee is nudged only for what they can act on, never when banned or on payout hold.
  v_quiet := p_payee IS NULL
          OR p_category NOT IN ('no_account', 'setup_unfinished', 'under_review', 'rejected', 'unusable', 'identity')
          OR EXISTS (SELECT 1 FROM public.profiles pr WHERE pr.user_id = p_payee
                       AND pr.ban_status IN ('banned', 'temp_banned', 'permanently_banned'))
          OR EXISTS (SELECT 1 FROM public.payout_holds ph WHERE ph.helper_id = p_payee);
  IF NOT v_quiet AND NOT EXISTS (SELECT 1 FROM public.payout_payee_reminders r
                                  WHERE r.payee_id = p_payee AND r.last_reminded_at > now() - interval '3 days') THEN
    v_remind := true;
    INSERT INTO public.payout_payee_reminders (payee_id, last_reminded_at) VALUES (p_payee, now())
    ON CONFLICT (payee_id) DO UPDATE SET last_reminded_at = now();
    UPDATE public.payout_payee_waits SET last_reminded_at = now() WHERE payout_kind = p_kind AND payout_id = p_payout_id;
    -- DEC-290: no account because stripe-connect cleared the old one as unusable (its server-written 'stale-clear'
    -- row; tags.origin is stamped 'server' only for non-client roles), so the payee hears why, not only "Add your bank".
    v_cleared := p_category = 'no_account' AND EXISTS (SELECT 1 FROM public.error_logs el
      WHERE el.user_id = p_payee AND el.tags ->> 'kind' = 'stale-clear' AND el.tags ->> 'source' = 'stripe-connect'
        AND el.tags ->> 'origin' = 'server');
    PERFORM public.declutter_notify(p_payee, 'payment',
      CASE WHEN v_cleared THEN 'Add your bank again to get paid' ELSE CASE p_category
        WHEN 'identity' THEN 'Verify your ID to get paid'
        WHEN 'under_review' THEN 'Stripe is reviewing your payout account'
        WHEN 'rejected' THEN 'Your payout account needs help'
        WHEN 'unusable' THEN 'Add your bank again to get paid'
        -- DEC-290: a payee who never started is told to add a bank, not to "finish".
        WHEN 'no_account' THEN format('Add your bank to get your $%s', v_amount)
        ELSE 'Finish with Stripe to get paid' END END,
      CASE WHEN v_cleared THEN format('Your old payout account stopped working. Add your bank again in You › Money and we send your $%s within about an hour.', v_amount)
      ELSE CASE p_category
        -- DEC-290: the deferred run waits up to about an hour after the check too, so never "right away".
        WHEN 'identity' THEN format('$%s is waiting for you. Verify your ID once with Stripe and we send it within about an hour.', v_amount)
        WHEN 'under_review' THEN format('$%s is waiting for you. Stripe is reviewing your payout account; we send it as soon as they finish. Nothing to do unless Stripe asks you for something.', v_amount)
        WHEN 'rejected' THEN format('$%s is waiting for you, but Stripe would not approve your payout account. Contact Louisiana Helpr support and we will help you sort it out.', v_amount)
        -- DEC-290: the tab is You > Money now (no Earnings tab), and a deferred payout goes out on the next run after
        -- setup, up to about an hour later, so never "right away".
        WHEN 'unusable' THEN format('$%s is waiting for you, but your payout account can no longer be used. Add your bank again in You › Money.', v_amount)
        -- "from your sale" only for a seller's payout: a delivery Helpr's pay or a manager's share is not a sale.
        WHEN 'no_account' THEN CASE WHEN p_kind IN ('declutter', 'shop')
          THEN format('$%s from your sale is waiting for you. Add your bank with Stripe in You › Money (about 5 minutes) and we send it within about an hour.', v_amount)
          ELSE format('$%s is waiting for you. Add your bank with Stripe in You › Money (about 5 minutes) and we send it within about an hour.', v_amount) END
        ELSE format('$%s is waiting for you. Finish the last Stripe step in You › Money and we send it within about an hour.', v_amount) END END,
      CASE p_category WHEN 'identity' THEN '/home?verify_id=1' ELSE '/profile?tab=earnings' END);
  END IF;
  -- Ops: ONCE per payout when its bound is reached; again only when the reason changed to
  -- one that will not fix itself. Only ANSWERED here: payout_payee_paged marks it after the
  -- Slack post went through.
  v_bound := CASE WHEN p_category IN ('rejected', 'unusable', 'payee_deleted', 'mixed_parties', 'banned', 'data_defect', 'needs_reconcile') THEN interval '0'
                  WHEN p_category IN ('transient', 'record_failed', 'unreadable') THEN interval '24 hours'
                  ELSE interval '7 days' END;
  IF (w.ops_paged_at IS NULL
      OR (w.paged_category IS DISTINCT FROM p_category AND p_category IN ('rejected', 'unusable', 'payee_deleted', 'mixed_parties', 'banned', 'data_defect', 'needs_reconcile')))
     AND w.first_waiting_at <= now() - v_bound THEN
    v_page := true;
  END IF;
  RETURN jsonb_build_object('page_due', v_page, 'reminded', v_remind, 'waiting_since', w.first_waiting_at,
    'payee_seed', COALESCE((SELECT pr.is_seed FROM public.profiles pr WHERE pr.user_id = p_payee), false));
END;
$fn$;

-- quote_job_funded_hires_quoter: restated from 20261209211846_unhireable_quote_cancel_refunds_in_full.sql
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
        'Payment arrived for "' || COALESCE(v_title, 'your quote') || '". Add your bank and finish your ID check and you''re booked.',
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

-- helpr_task_accept: restated from 20261104175521_q2390_last_member_not_found_is_404.sql
CREATE OR REPLACE FUNCTION public.helpr_task_accept(p_task_id uuid, p_pickup_slot_start timestamptz)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid;
  t public.helpr_tasks;
  v_reason text;
BEGIN
  IF public.is_caller_banned() THEN
    RAISE EXCEPTION 'account_restricted' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO t FROM public.helpr_tasks WHERE id = p_task_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'task_not_found' USING ERRCODE = 'PT404';
  END IF;
  PERFORM public.helpr_task_source_require_feature(t.source_kind);
  v_uid := public.helpr_task_assert_helpr();
  -- ID once (owner 2026-10-20): taking a delivery is the Helpr's accept, so it
  -- reads the one helper every accept reads. helpr_task_assert_helpr already
  -- refused an unready payout account, so what is left here is the ID.
  v_reason := public.helper_accept_block_reason(v_uid);
  IF v_reason = 'helper_identity_unverified' THEN
    RAISE EXCEPTION 'helper_identity_unverified' USING ERRCODE = '42501',
      HINT = 'Verify your ID to accept a delivery. You only do it once.';
  ELSIF v_reason IS NOT NULL THEN
    RAISE EXCEPTION 'payout_setup_incomplete' USING ERRCODE = '42501',
      HINT = 'Add your bank in Settings before you take a delivery.';
  END IF;
  IF v_uid IN (t.customer_id, t.pickup_contact_id) THEN
    RAISE EXCEPTION 'own_task' USING ERRCODE = '42501', HINT = 'You cannot deliver your own sale.';
  END IF;
  IF public.are_users_blocked(v_uid, t.customer_id) OR public.are_users_blocked(v_uid, t.pickup_contact_id)
     OR NOT public.helpr_task_same_stripe_mode(v_uid, t.customer_id) THEN
    RAISE EXCEPTION 'task_not_found' USING ERRCODE = 'PT404';
  END IF;
  -- 20261028012406 (lh-authz-rls review nit 1): the vehicle row stays as read until this
  -- take commits, so helpr_set_vehicle cannot drop what this delivery needs meanwhile.
  PERFORM 1 FROM public.helpr_vehicles v WHERE v.user_id = v_uid FOR SHARE;
  IF NOT public.helpr_task_vehicle_fits(v_uid, t.size) THEN
    -- 20261028012406 (Q2452, owner 2026-10-28): every delivery needs a car.
    IF NOT EXISTS (SELECT 1 FROM public.helpr_vehicles v WHERE v.user_id = v_uid AND v.has_car) THEN
      RAISE EXCEPTION 'vehicle_needs_car' USING ERRCODE = '42501',
        HINT = 'Add your car under Your vehicle to take deliveries.';
    END IF;
    RAISE EXCEPTION 'vehicle_too_small' USING ERRCODE = '42501',
      HINT = 'This item needs a truck (and a second person for extra large). Add your truck under Your vehicle.';
  END IF;
  t := public.helpr_task_lock(p_task_id);
  IF t.status <> 'open' OR t.open_until <= now() THEN
    RAISE EXCEPTION 'task_taken' USING ERRCODE = '55000', HINT = 'Another Helpr took this delivery, or it closed.';
  END IF;
  -- Taking a delivery shows its pickup address, so taking and backing out must
  -- not be a way to collect addresses (lh-authz-rls review #4, 2026-10-16): a
  -- Helpr never takes back a delivery they backed out of or missed, and three
  -- back-outs or misses in 7 days pause taking new ones for the rest of that week.
  IF EXISTS (SELECT 1 FROM public.helpr_task_events e
              WHERE e.task_id = t.id AND e.actor_id = v_uid AND e.task_event IN ('released', 'helpr_no_show')) THEN
    RAISE EXCEPTION 'task_taken' USING ERRCODE = '55000', HINT = 'Another Helpr took this delivery, or it closed.';
  END IF;
  IF public.helpr_task_source_held(t.source_kind, t.source_id) THEN
    RAISE EXCEPTION 'problem_open' USING ERRCODE = '55000';
  END IF;
  -- At most 2 deliveries taken and not yet picked up at a time, so a Helpr
  -- cannot take every nearby delivery at once to read the addresses
  -- (lh-authz-rls re-review #1, 2026-10-16).
  IF (SELECT count(*) FROM public.helpr_tasks x WHERE x.helpr_id = v_uid AND x.status = 'accepted') >= 2 THEN
    RAISE EXCEPTION 'too_many_taken' USING ERRCODE = '55000',
      HINT = 'Pick up one of your deliveries before you take another.';
  END IF;
  IF (SELECT count(*) FROM public.helpr_task_events e
       WHERE e.actor_id = v_uid AND e.task_event IN ('released', 'helpr_no_show')
         AND e.detail IS DISTINCT FROM 'seller_moved'
         AND e.created_at > now() - interval '7 days') >= 3 THEN
    RAISE EXCEPTION 'too_many_releases' USING ERRCODE = '55000',
      HINT = 'You backed out of or missed 3 deliveries this week. You can take new ones again in a few days.';
  END IF;
  IF p_pickup_slot_start IS NULL OR p_pickup_slot_start <= now()
     OR p_pickup_slot_start + interval '30 minutes' > t.latest_pickup_at
     OR NOT public.helpr_task_source_slot_ok(t.source_kind, t.source_id, p_pickup_slot_start) THEN
    RAISE EXCEPTION 'invalid_slot' USING ERRCODE = '22023',
      HINT = 'Pick a time in the future, inside the seller''s pickup times.';
  END IF;
  UPDATE public.helpr_tasks
     SET status = 'accepted', helpr_id = v_uid, accepted_at = now(), pickup_slot_start = p_pickup_slot_start, updated_at = now()
   WHERE id = t.id AND status = 'open';
  PERFORM public.helpr_task_log(t.id, 'accepted', v_uid, to_char(p_pickup_slot_start, 'YYYY-MM-DD"T"HH24:MI:SSOF'));
  PERFORM public.helpr_task_source_event(t.id, 'accepted', NULL);
  RETURN jsonb_build_object('result', 'accepted', 'pickup_slot_start', p_pickup_slot_start);
END;
$fn$;

-- helpr_task_assert_helpr: restated from 20261027165232_delivery_take_without_payout_setup.sql
CREATE OR REPLACE FUNCTION public.helpr_task_assert_helpr()
RETURNS uuid
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_missing text[];
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;
  IF public.is_caller_banned() THEN
    RAISE EXCEPTION 'account_restricted' USING ERRCODE = '42501';
  END IF;
  IF public.member_under_18(v_uid) THEN
    RAISE EXCEPTION 'under_18' USING ERRCODE = '42501', HINT = 'You must be 18 or older to deliver.';
  END IF;
  IF public.declutter_active_strike_count(v_uid) >= 3 THEN
    RAISE EXCEPTION 'declutter_strikes_blocked' USING ERRCODE = '42501';
  END IF;
  -- Payout setup gates a delivery only while the payout_after_hire switch is off for this member
  -- (helper_accept_missing, the one readiness read every accept uses); 'unknown' = no profile row.
  v_missing := public.helper_accept_missing(v_uid);
  IF 'unknown' = ANY (v_missing) OR 'payout_setup' = ANY (v_missing) THEN
    RAISE EXCEPTION 'payout_setup_incomplete' USING ERRCODE = '42501',
      HINT = 'Add your bank in Settings before you take a delivery.';
  END IF;
  RETURN v_uid;
END;
$fn$;
