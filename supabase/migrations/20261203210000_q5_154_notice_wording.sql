-- Q5-154 (fix queue 12-3, Low first-time clarity). Notice wording only: no amount, status, strike, transfer, refund
-- or timing changes. Each function is restated VERBATIM from its newest definition, changing only the lines marked
-- CHANGED 20261203210000. Replay-safe: CREATE OR REPLACE of existing functions; grants restated as live.
--
--   FTU-0553 / FTU-1747  sweep_confirm_reminders_and_repost (20261008205730): the reminder quoted a button that does
--     not exist ('Tap "Confirm You'll Be at the Job"'); the card's button is Confirm. The repost notice now says
--     what the server records: the repost writes no strike (it only closes the application as 'not_confirmed').
--   FTU-1747  helper_mark_on_the_way (20261103043002): the same quoted button in the not-confirmed HINT.
--   FTU-1008  helpr_task_offer_online (20261027203030): '$23 · 7 mi · pickup in Mid City' under 'New delivery near
--     you' read as 7 miles away; the 7 miles is the trip. Now '$23 for a 7-mile trip · pickup in Mid City'.
--   FTU-0586 / FTU-0546  notify_on_payment_escrowed (20261111200206): 'released to your account' did not say where
--     the money went; 'Job funded / Payment for X is held' read like a problem. The payout_transfers amount lookup
--     and its no-amount fallback keep. The 'Job funded' title keeps (jobs_notice_email_type routes the email by it).
--
-- Proof: src/test/fixQueue1203/q5-154.test.ts (newest definitions) and
-- src/test/pglite/q5154NoticeWording.pglite.mjs (red with NEW_MIGRATION=skip, green with it, applied 3x).

-- ── sweep_confirm_reminders_and_repost: from 20261008205730_confirm_reminders_nudge_and_repost.sql ──
-- ── 2. REMINDERS EVERY 3 HOURS, AND THE REPOST ─────────────────────────────
CREATE OR REPLACE FUNCTION public.sweep_confirm_reminders_and_repost()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $fn$
DECLARE
  r record;
  v_reminded integer := 0;
  v_reposted integer := 0;
  v_name text;
BEGIN
  FOR r IN
    SELECT j.id, j.title, j.customer_id, j.helper_id,
           (j.date_needed + COALESCE(j.start_time, '00:00'::time)) AT TIME ZONE 'America/Chicago' AS starts_at
      FROM public.jobs j
     WHERE j.status = 'accepted'
       AND j.helper_id IS NOT NULL
       AND j.helper_confirmed_at IS NOT NULL
       AND j.helper_dayof_confirmed_at IS NULL
       AND j.is_group_job IS NOT TRUE
       AND j.parent_job_id IS NULL
       AND j.date_needed IS NOT NULL
       AND NOT public.job_posted_by_seed(j.customer_id)
       AND (j.date_needed + COALESCE(j.start_time, '00:00'::time)) AT TIME ZONE 'America/Chicago'
           BETWEEN now() AND now() + interval '24 hours'
     FOR UPDATE OF j SKIP LOCKED
  LOOP
    IF r.starts_at <= now() + interval '2 hours' THEN
      -- THE REPOST. The flag tells record_backout_notice this is not a cancel.
      PERFORM set_config('app.repost_unconfirmed', '1', true);
      UPDATE public.jobs
         SET status = 'open', helper_id = NULL, response_deadline = NULL,
             helper_confirmed_at = NULL, helper_dayof_confirmed_at = NULL,
             dayof_confirm_reminder_sent_at = NULL, dayof_unanswered_poster_alert_sent_at = NULL,
             start_reminder_sent_at = NULL
       WHERE id = r.id AND status = 'accepted' AND helper_id = r.helper_id AND helper_dayof_confirmed_at IS NULL;
      PERFORM set_config('app.repost_unconfirmed', '0', true);
      IF FOUND THEN
        UPDATE public.applications SET status = 'rejected', closed_reason = 'not_confirmed'
         WHERE job_id = r.id AND helper_id = r.helper_id AND status = 'accepted';
        INSERT INTO public.notifications (user_id, title, message, type, link, job_id)
        VALUES (r.helper_id, 'Job reposted',
                -- CHANGED 20261203210000 (FTU-0553): say what the server records. The repost writes no strike.
                'You didn''t confirm "' || COALESCE(r.title, 'the job') || '" 2 hours before it started, so it was reposted to other Helprs. Don''t go. This isn''t a strike.',
                'warning', '/jobs?job=' || r.id::text, r.id);
        v_reposted := v_reposted + 1;
      END IF;
    ELSIF NOT EXISTS (SELECT 1 FROM public.notifications n
                       WHERE n.user_id = r.helper_id AND n.job_id = r.id
                         AND n.title IN ('Still on for tomorrow?', 'Confirm you''ll be there', 'Please confirm')
                         AND n.created_at > now() - interval '3 hours') THEN
      INSERT INTO public.notifications (user_id, title, message, type, link, job_id)
      VALUES (r.helper_id, 'Confirm you''ll be there',
              -- CHANGED 20261203210000 (FTU-0553/FTU-1747): the card's button is Confirm, not a Title Case name.
              'Open "' || COALESCE(r.title, 'the job') || '" and tap Confirm. If you haven''t confirmed 2 hours before it starts, it''s reposted to other Helprs.',
              'job_update', '/jobs?job=' || r.id::text, r.id);
      v_reminded := v_reminded + 1;
    END IF;
  END LOOP;
  RETURN jsonb_build_object('reminded', v_reminded, 'reposted', v_reposted);
END;
$fn$;
REVOKE ALL ON FUNCTION public.sweep_confirm_reminders_and_repost() FROM PUBLIC, anon, authenticated;

-- ── helpr_task_offer_online: from 20261027203030_helpr_go_online_for_deliveries.sql ──
CREATE OR REPLACE FUNCTION public.helpr_task_offer_online()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  o record;
  v_pay integer;
BEGIN
  IF NEW.status <> 'open' OR NEW.open_until <= now() THEN
    RETURN NEW;
  END IF;
  v_pay := public.helpr_payout_round_down_cents(NEW.pay_cents - NEW.fee_cents);
  -- The offer is a courtesy on top of the Deliver list: it must never stop a paid order's delivery
  -- task from being created. Each Helpr's notice is its own sub-block (one failure loses one offer,
  -- not every offer: lh-authz-rls review #3); a failure is raised as a WARNING and the insert goes on.
  BEGIN
  UPDATE public.helpr_delivery_online SET near_lat = NULL, near_lng = NULL
   WHERE online_until <= now() AND near_lat IS NOT NULL;
  FOR o IN
    SELECT h.user_id
      FROM public.helpr_delivery_online h
     WHERE h.online_until > now() AND h.near_lat IS NOT NULL
       AND public.helpr_task_distance_m(h.near_lat, h.near_lng, round(NEW.pickup_lat, 2), round(NEW.pickup_lng, 2))
           <= h.radius_miles * 1609.344
       -- Could this Helpr take it right now? helpr_task_assert_helpr's and helpr_tasks_open_near's
       -- checks, for this member instead of the caller (they went online through the gate; this
       -- re-checks at offer time: a ban, strikes or a lapsed payout gate since then means no offer).
       AND h.user_id IS DISTINCT FROM NEW.customer_id AND h.user_id IS DISTINCT FROM NEW.pickup_contact_id
       AND EXISTS (SELECT 1 FROM public.profiles pr WHERE pr.user_id = h.user_id
                     AND COALESCE(pr.ban_status, 'active') NOT IN ('banned', 'temp_banned', 'permanently_banned')
                     AND pr.under_13_blocked_at IS NULL)
       AND NOT public.member_under_18(h.user_id)
       AND public.declutter_active_strike_count(h.user_id) < 3
       AND NOT ('unknown' = ANY (public.helper_accept_missing(h.user_id)) OR 'payout_setup' = ANY (public.helper_accept_missing(h.user_id)))
       AND public.helpr_task_vehicle_fits(h.user_id, NEW.size)
       AND NOT public.are_users_blocked(h.user_id, NEW.customer_id)
       AND NOT public.are_users_blocked(h.user_id, NEW.pickup_contact_id)
       AND public.helpr_task_same_stripe_mode(h.user_id, NEW.customer_id)
       -- The member switch, per Helpr: someone the 'declutter' switch stops covering gets no offers.
       AND public.feature_enabled_for_user('declutter', h.user_id)
     ORDER BY public.helpr_task_distance_m(h.near_lat, h.near_lng, round(NEW.pickup_lat, 2), round(NEW.pickup_lng, 2)), h.user_id
     LIMIT 25
  LOOP
    BEGIN
      PERFORM public.declutter_notify(o.user_id, 'job_match', 'New delivery near you',
        -- CHANGED 20261203210000 (FTU-1008): the miles are the trip, not how far away it is.
        format('$%s for a %s-mile trip · pickup in %s', (v_pay / 100)::text, NEW.trip_miles, NEW.pickup_area),
        '/declutter?view=deliver', NEW.customer_id);
    EXCEPTION WHEN OTHERS THEN
      RAISE WARNING 'helpr_task_offer_online: offer of task % to % not sent: %', NEW.id, o.user_id, SQLERRM;
    END;
  END LOOP;
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'helpr_task_offer_online: offers for task % not sent: %', NEW.id, SQLERRM;
  END;
  RETURN NEW;
END;
$fn$;
REVOKE ALL ON FUNCTION public.helpr_task_offer_online() FROM PUBLIC, anon, authenticated;

-- ── helper_mark_on_the_way: from 20261103043002_job_offers_arrival_continue_day_not_found_is_404.sql ──
CREATE OR REPLACE FUNCTION public.helper_mark_on_the_way(p_job_id uuid, p_lat double precision DEFAULT NULL::double precision, p_lng double precision DEFAULT NULL::double precision)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_job public.jobs;
  v_now timestamptz := now();
  v_tracking_id uuid;
  v_start timestamptz;
BEGIN
  -- Lock the row: two concurrent taps must not both run the transition.
  SELECT * INTO v_job FROM public.jobs WHERE id = p_job_id FOR UPDATE;
  IF v_job.id IS NULL THEN
    RAISE EXCEPTION 'job_not_found' USING ERRCODE = 'PT404';
  END IF;
  IF auth.uid() IS NULL OR auth.uid() IS DISTINCT FROM v_job.helper_id THEN
    RAISE EXCEPTION 'not_the_assigned_helper' USING ERRCODE = '42501';
  END IF;
  IF v_job.status NOT IN ('accepted', 'in_progress') THEN
    RAISE EXCEPTION 'job_not_active' USING ERRCODE = '23514',
      HINT = 'On-the-way can only be marked on an accepted or in-progress job.';
  END IF;
  IF v_job.helper_confirmed_at IS NULL THEN
    RAISE EXCEPTION 'helper_not_confirmed' USING ERRCODE = '23514',
      HINT = 'Confirm the job before heading out.';
  END IF;

  -- THE DAY-BEFORE CONFIRM AND THE 2-HOUR WINDOW (Q1570). A second tap after
  -- heading out is a no-op below, never refused here.
  IF v_job.helper_on_the_way_at IS NULL
     AND NOT public.job_posted_by_seed(v_job.customer_id) THEN
    IF v_job.helper_dayof_confirmed_at IS NULL THEN
      RAISE EXCEPTION 'helper_not_dayof_confirmed' USING ERRCODE = '23514',
        HINT = 'Open the job and tap Confirm before heading out.'; -- CHANGED 20261203210000 (FTU-1747)
    END IF;
    IF v_job.date_needed IS NOT NULL THEN
      v_start := (v_job.date_needed + COALESCE(v_job.start_time, '00:00'::time)) AT TIME ZONE 'America/Chicago';
      IF (v_job.start_time IS NOT NULL AND v_now < v_start - interval '2 hours')
         OR (v_job.start_time IS NULL AND v_now < v_start) THEN
        RAISE EXCEPTION 'on_the_way_too_early' USING ERRCODE = '23514',
          HINT = 'I''m On My Way turns on 2 hours before the job starts.';
      END IF;
    END IF;
  END IF;

  -- Tracking row: job_tracking has no unique(job_id, helper_id), so update
  -- the newest existing row for this pair, else insert one.
  SELECT id INTO v_tracking_id
    FROM public.job_tracking
   WHERE job_id = p_job_id AND helper_id = v_job.helper_id
   ORDER BY created_at DESC
   LIMIT 1;

  IF v_tracking_id IS NOT NULL THEN
    UPDATE public.job_tracking
       SET status = 'on_the_way',
           latitude = p_lat,
           longitude = p_lng,
           updated_at = v_now
     WHERE id = v_tracking_id;
  ELSE
    INSERT INTO public.job_tracking (job_id, helper_id, status, latitude, longitude)
    VALUES (p_job_id, v_job.helper_id, 'on_the_way', p_lat, p_lng)
    RETURNING id INTO v_tracking_id;
  END IF;

  -- ONE update: status transition + departure stamp together, so the notify
  -- trigger sees both in a single firing and an interrupted run can never
  -- leave one without the other.
  UPDATE public.jobs
     SET status = CASE WHEN status = 'accepted' THEN 'in_progress' ELSE status END,
         helper_on_the_way_at = COALESCE(helper_on_the_way_at, v_now)
   WHERE id = p_job_id;

  RETURN v_tracking_id;
END;
$function$;

REVOKE ALL ON FUNCTION public.helper_mark_on_the_way(uuid, double precision, double precision) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.helper_mark_on_the_way(uuid, double precision, double precision) TO authenticated, service_role;

-- ── notify_on_payment_escrowed: from 20261111200206_payout_notice_says_the_amount.sql ──
CREATE OR REPLACE FUNCTION public.notify_on_payment_escrowed()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_pref boolean;
  v_title text;
  v_msg text;
  v_member uuid;
  v_confirm_by timestamptz;
BEGIN
  -- Q1995: a cancelled (or completed) job promoted to escrow by a late bank settlement is refunded within the hour
  -- (void-cancelled-payments Part A); nobody is told their money is held for a job that is over.
  IF NEW.payment_status = 'escrow' AND (OLD.payment_status IS DISTINCT FROM 'escrow')
     AND OLD.payment_status IS DISTINCT FROM 'chargeback'
     AND OLD.payment_status IS DISTINCT FROM 'cancelling'
     AND COALESCE(NEW.status::text, '') NOT IN ('cancelled', 'completed') THEN
    v_title := 'Payment secured';
    v_msg := 'Your payment for "' || NEW.title || '" is safely held and will be released after the job is completed.';

    IF true THEN -- CHANGED 20261108201000 (audit 11-08 #6): the row is always written; the switch gates push
      INSERT INTO public.notifications (user_id, title, message, type, link)
      VALUES (NEW.customer_id, v_title, v_msg, 'financial_alerts', '/posts?job=' || NEW.id::text);
      PERFORM public.log_notification(NEW.customer_id, 'financial_alerts', 'in_app', 'sent', v_title, NEW.id);
    END IF;

    -- Also notify helper their job is funded
    IF NEW.helper_id IS NOT NULL THEN
      IF true THEN -- CHANGED 20261108201000 (audit 11-08 #6): the row is always written; the switch gates push
        -- A3-38: the Helpr's next step is the day-before confirm, owed until CONFIRM_DEADLINE_HOURS_BEFORE_START
        -- before the start (confirmDeadlineMs; a start with no time is midnight, as the sweep reads it). Not
        -- "Get to work!": the work may be days away. Already confirmed, or that instant passed: no next step.
        IF NEW.date_needed IS NOT NULL THEN
          v_confirm_by := ((NEW.date_needed + COALESCE(NEW.start_time, '00:00'::time)) AT TIME ZONE 'America/Chicago')
                          - interval '2 hours';
        END IF;
        -- CHANGED 20261203210000 (FTU-0546): plain words; 'is held' read like a problem.
        v_msg := 'The person who posted this job paid for "' || NEW.title || '". We hold the money safely and pay you after the job is approved.'
          || CASE WHEN NEW.helper_confirmed_at IS NULL AND v_confirm_by > now()
                  THEN ' Next: confirm you''ll be there by '
                       || to_char(v_confirm_by AT TIME ZONE 'America/Chicago', 'Dy, Mon FMDD "at" FMHH12:MI AM') || '.'
                  ELSE '' END;
        INSERT INTO public.notifications (user_id, title, message, type, link)
        VALUES (NEW.helper_id, 'Job funded', v_msg, 'financial_alerts', '/jobs?job=' || NEW.id::text);
        PERFORM public.log_notification(NEW.helper_id, 'financial_alerts', 'in_app', 'sent', 'Job funded', NEW.id);
      END IF;
    END IF;
  END IF;

  -- Payout released
  IF NEW.payment_status = 'released' AND OLD.payment_status IS DISTINCT FROM 'released' AND NEW.helper_id IS NOT NULL
     AND OLD.payment_status IS DISTINCT FROM 'chargeback'
     AND OLD.payment_status IS DISTINCT FROM 'cancelling' THEN
    IF true THEN -- CHANGED 20261108201000 (audit 11-08 #6): the row is always written; the switch gates push
      INSERT INTO public.notifications (user_id, title, message, type, link, job_id)
      -- CHANGED 20261111200206 (F479): the amount from this Helpr's live payout_transfers row; none -> the old words.
      VALUES (NEW.helper_id, 'Payout released',
        'Your ' || COALESCE((SELECT '$' || to_char(t.amount_cents / 100.0, 'FM999990.00') || ' ' FROM public.payout_transfers t
                              WHERE t.job_id = NEW.id AND t.helper_id = NEW.helper_id AND t.status IN ('pending', 'paid')
                              ORDER BY t.created_at DESC LIMIT 1), '')
          || 'pay for "' || NEW.title || '" is on its way to your bank. It lands on your usual payout schedule.', -- CHANGED 20261203210000 (FTU-0586)
        'financial_alerts', '/profile?tab=earnings', NEW.id);
      PERFORM public.log_notification(NEW.helper_id, 'financial_alerts', 'in_app', 'sent', 'Payout released', NEW.id);
    END IF;
  END IF;

  -- A crew (Q407): the payout fan-out releases the job once EVERY member is
  -- paid, so every member hears it, each on their own preference.
  IF NEW.is_group_job IS TRUE
     AND NEW.payment_status = 'released' AND OLD.payment_status IS DISTINCT FROM 'released'
     AND OLD.payment_status IS DISTINCT FROM 'chargeback'
     AND OLD.payment_status IS DISTINCT FROM 'cancelling' THEN
    FOR v_member IN
      SELECT g.helper_id FROM public.group_job_helpers g
       WHERE g.job_id = NEW.id AND g.helper_id IS NOT NULL
    LOOP
      IF true THEN -- CHANGED 20261108201000 (audit 11-08 #6): the row is always written; the switch gates push
        INSERT INTO public.notifications (user_id, title, message, type, link, job_id)
        -- CHANGED 20261111200206 (F479): each member's own live payout_transfers row; none -> the old words.
        VALUES (v_member, 'Payout released',
          'Your ' || COALESCE((SELECT '$' || to_char(t.amount_cents / 100.0, 'FM999990.00') || ' ' FROM public.payout_transfers t
                                WHERE t.job_id = NEW.id AND t.helper_id = v_member AND t.status IN ('pending', 'paid')
                                ORDER BY t.created_at DESC LIMIT 1), '')
            || 'pay for "' || NEW.title || '" is on its way to your bank. It lands on your usual payout schedule.', -- CHANGED 20261203210000 (FTU-0586)
          'financial_alerts', '/profile?tab=earnings', NEW.id);
        PERFORM public.log_notification(v_member, 'financial_alerts', 'in_app', 'sent', 'Payout released', NEW.id);
      END IF;
    END LOOP;
  END IF;

  RETURN NEW;
END;
$function$
;

REVOKE ALL ON FUNCTION public.notify_on_payment_escrowed() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.notify_on_payment_escrowed() TO service_role;
