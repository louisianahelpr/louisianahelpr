-- BDQ-06: a deadline that ran out while the app was down does not cost a Helpr their job or give a buyer a strike.
--
-- What was there: both sweeps run within minutes of the server coming back, and neither knew it had been away. A Helpr
-- whose "confirm by" passed during an outage was taken off the job by the first run, and a buyer whose 24 hours to pay
-- ended during it got a strike, without either having been able to tap anything.
--
-- What this does, and nothing more: after an outage of 15 minutes or longer, a deadline that ended during it, or shortly
-- after it, moves: a Helpr's "confirm by" to ONE hour after the server came back, a buyer's checkout to TWO (the
-- sweep's last reminder says "2 hours left to check out", and that has to be true). No strike, no fee, no payment and
-- no other rule changes.
--   recent_outage()                     NEW: the last gap of 15 minutes or more between scheduled runs, if it ended less
--                                       than an hour ago. Some job runs every minute, so a gap means the database or its
--                                       scheduler was away. Read live, so the first sweep after an outage already sees it.
--                                       It cannot see an outage where only the website or the API was down.
--   declutter_outage_grace()           NEW: gives two hours to accepted offers waiting for payment (the only
--                                       checkout that carries a strike). declutter_deadline_sweep itself is unchanged.
--                                       The declutter-deadlines job calls it right before the sweep; same name and minutes.
--   sweep_confirm_reminders_and_repost  restated from 20261222070104; the lines marked BDQ-06 are the only change. The
--                                       asks keep going out and name the new time. A job whose start comes first is not
--                                       reposted at all, as for a late hire.
-- Replay-safe. Proof: src/test/pglite/deadlinesWaitAfterOutage.pglite.mjs.

CREATE OR REPLACE FUNCTION public.recent_outage()
RETURNS TABLE(down_from timestamptz, back_at timestamptz)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $fn$
BEGIN
  IF to_regclass('cron.job_run_details') IS NULL THEN
    RETURN;
  END IF;
  -- By runid, the table's one index: about 550 runs an hour on 2026-12-28, so 2,000 reach well past the hour looked at.
  -- now() stands for the run that is asking: right after an outage no other run has finished yet.
  RETURN QUERY
    SELECT g.prev, g.t
      FROM (SELECT x.t, lag(x.t) OVER (ORDER BY x.t) AS prev
              FROM (SELECT y.start_time AS t
                      FROM (SELECT d.start_time FROM cron.job_run_details d
                             WHERE d.status = 'succeeded' ORDER BY d.runid DESC LIMIT 2000) y
                    UNION ALL SELECT now()) x) g
     WHERE g.t - g.prev >= interval '15 minutes' AND g.t > now() - interval '1 hour'
     ORDER BY g.t DESC LIMIT 1;
END;
$fn$;
REVOKE ALL ON FUNCTION public.recent_outage() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.recent_outage() TO service_role;

CREATE OR REPLACE FUNCTION public.declutter_outage_grace()
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $fn$
DECLARE
  o     record;
  v_ids uuid[];
  v_n   integer := 0;
BEGIN
  SELECT * INTO o FROM public.recent_outage();
  IF FOUND THEN
    SELECT array_agg(c.id) INTO v_ids FROM public.declutter_cart_items c
     WHERE c.status = 'in_cart' AND c.source = 'offer' AND c.price_cents > 0
       AND c.checkout_by > o.down_from AND c.checkout_by < o.back_at + interval '2 hours';
    -- Items before lines, the order the sweep and the checkout lock them in.
    PERFORM 1 FROM public.declutter_items i
      WHERE i.id IN (SELECT c.item_id FROM public.declutter_cart_items c WHERE c.id = ANY (v_ids)) ORDER BY i.id FOR UPDATE;
    UPDATE public.declutter_cart_items c SET checkout_by = o.back_at + interval '2 hours'
     WHERE c.id = ANY (v_ids) AND c.status = 'in_cart' AND c.checkout_by < o.back_at + interval '2 hours';
    GET DIAGNOSTICS v_n = ROW_COUNT;
  END IF;
  RETURN v_n;
END;
$fn$;
REVOKE ALL ON FUNCTION public.declutter_outage_grace() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.declutter_outage_grace() TO service_role;

DO $do$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_namespace WHERE nspname = 'cron') THEN
    PERFORM cron.schedule('declutter-deadlines', '4-59/10 * * * *',
      -- The FROM row is made before the sweep in the SELECT list runs (OFFSET 0 keeps it a step of its own).
      $c$SELECT public.cron_record_work('declutter-deadlines', to_jsonb(public.declutter_deadline_sweep()))
  FROM (SELECT public.declutter_outage_grace() OFFSET 0) AS g(given);$c$);
  END IF;
END
$do$;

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
  v_by text;
  v_due timestamptz;
  v_late boolean;
  v_notice record;
  v_text record;
  v_outage record;  -- BDQ-06
BEGIN
  -- BDQ-06: no recent outage leaves both columns null, and every comparison with them below is then not true.
  SELECT * INTO v_outage FROM public.recent_outage();
  FOR r IN
    SELECT j.id, j.title, j.customer_id, j.helper_id, j.dayof_confirm_reminder_sent_at, j.accepted_at, j.helper_confirmed_at,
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
    -- JOB-244: one job's failure is logged and skipped; it never rolls back the others.
    BEGIN
      -- CHANGED (FTU-1728): the deadline is 2 hours before the start, or 1 hour after the hire when that is later
      -- (posters can hire up to 15 minutes before the start), never past the start. A Helpr hired 2h09m out had 9
      -- minutes; one hired inside 2 hours was reposted by the next run. A job whose deadline is its start is never
      -- reposted here (this loop only reads jobs that have not started). Same rule as confirmDeadlineMs
      -- (supabase/functions/_shared/confirmDeadline.ts, CONFIRM_GRACE_AFTER_HIRE_MINUTES).
      v_due := LEAST(r.starts_at, GREATEST(r.starts_at - interval '2 hours', COALESCE(r.accepted_at + interval '1 hour', r.starts_at - interval '2 hours')));
      -- BDQ-06: a deadline that ended while the server was away, or in the hour after, is one hour after it came back.
      IF v_due > v_outage.down_from AND v_due < v_outage.back_at + interval '1 hour' THEN
        v_due := LEAST(r.starts_at, v_outage.back_at + interval '1 hour');
      END IF;
      -- JOB-612: the deadline as a clock time ("Thu 7:00 AM"), the moment the repost happens.
      v_by := to_char(v_due AT TIME ZONE 'America/Chicago', 'FMDy FMHH12:MI AM');
      -- COMBINED (JOB-236, owner Q1 answer A): a Helpr hired (helper_confirmed_at / accepted_at, the accept stamps) or
      -- whose time was moved (an accepted job_schedule_change_requests row) inside the last 2.5 hours before the start
      -- is never reposted; they are asked every 30 minutes instead. Everyone else keeps FTU-1728's deadline above.
      -- GREATEST skips a NULL stamp (accepted_at is NULL on older rows) and COALESCE keeps v_late a real boolean, so
      -- NOT v_late never reads NULL and silently skips a repost that is due.
      v_late := COALESCE(GREATEST(r.helper_confirmed_at, r.accepted_at) > r.starts_at - interval '2 hours 30 minutes', false)
        OR EXISTS (SELECT 1 FROM public.job_schedule_change_requests c
                    WHERE c.job_id = r.id AND c.status = 'accepted'
                      AND c.decided_at > r.starts_at - interval '2 hours 30 minutes');
      IF now() >= v_due AND v_due < r.starts_at AND NOT v_late THEN
        -- THE REPOST. The flag tells record_backout_notice this is not a cancel.
        PERFORM set_config('app.repost_unconfirmed', '1', true);
        UPDATE public.jobs
           SET status = 'open', helper_id = NULL, response_deadline = NULL,
               helper_confirmed_at = NULL, helper_dayof_confirmed_at = NULL,
               dayof_confirm_reminder_sent_at = NULL, dayof_unanswered_poster_alert_sent_at = NULL,
               start_reminder_sent_at = NULL
         WHERE id = r.id AND status = 'accepted' AND helper_id = r.helper_id AND helper_dayof_confirmed_at IS NULL;
        IF FOUND THEN
          PERFORM set_config('app.repost_unconfirmed', '0', true);
          UPDATE public.applications SET status = 'rejected', closed_reason = 'not_confirmed'
           WHERE job_id = r.id AND helper_id = r.helper_id AND status = 'accepted';
          INSERT INTO public.notifications (user_id, title, message, type, link, job_id)
          VALUES (r.helper_id, 'Job reposted',
                  'You didn''t confirm "' || COALESCE(r.title, 'the job') || '" by ' || v_by || ', so it was reposted to other Helprs. Don''t go. This isn''t a strike.',
                  'warning', '/jobs?job=' || r.id::text, r.id);
          -- JOB-239: the poster hears it NOW (bell + push), in the back-out banner's own words. Marking the banner
          -- pushed keeps sweep_backout_notice_reminders from sending the same thing again 30 minutes later.
          SELECT n.id, n.actor_name INTO v_notice
            FROM public.backout_notices n
           WHERE n.job_id = r.id AND n.user_id = r.customer_id AND n.backout_kind = 'helper_unconfirmed'
             AND n.acknowledged_at IS NULL
           ORDER BY n.created_at DESC
           LIMIT 1;
          SELECT * INTO v_text FROM public.backout_notice_text('helper_unconfirmed', v_notice.actor_name, r.title);
          INSERT INTO public.notifications (user_id, title, message, type, link, job_id)
          VALUES (r.customer_id, v_text.title, v_text.message, 'warning', '/posts?job=' || r.id::text, r.id);
          IF v_notice.id IS NOT NULL THEN
            UPDATE public.backout_notices SET last_push_at = now() WHERE id = v_notice.id;
          END IF;
          v_reposted := v_reposted + 1;
        ELSE
          PERFORM set_config('app.repost_unconfirmed', '0', true);
        END IF;
      ELSIF v_late THEN
        IF NOT EXISTS (SELECT 1 FROM public.notifications n
                        WHERE n.user_id = r.helper_id AND n.job_id = r.id
                          AND n.title IN ('Still on for tomorrow?', 'Still on for today?', 'Confirm you''ll be there', 'Please confirm')
                          AND n.created_at > now() - interval '30 minutes') THEN
          INSERT INTO public.notifications (user_id, title, message, type, link, job_id)
          VALUES (r.helper_id, 'Confirm you''ll be there',
                  'Open "' || COALESCE(r.title, 'the job') || '" and tap Confirm so the person who posted it knows you''re coming.',
                  'job_update', '/jobs?job=' || r.id::text, r.id);
          v_reminded := v_reminded + 1;
        END IF;
      -- JOB-617: "Still on for tomorrow?" (sweep_dayof_confirm_reminders) is the first ask; these follow it up to the
      -- repost. The T-23h30m fallback keeps a Helpr that sweep skipped reminded.
      -- CHANGED (JOB-623): when each one goes is confirm_ask_is_due's answer. It was "3 hours since the last one",
      -- which sent asks at midnight and 3 AM; now the same number is spread over 7 AM to 9 PM Central.
      ELSIF (r.dayof_confirm_reminder_sent_at IS NOT NULL OR r.starts_at <= now() + interval '23 hours 30 minutes')
        AND public.confirm_ask_is_due(
              now(),
              (SELECT max(n.created_at) FROM public.notifications n
                WHERE n.user_id = r.helper_id AND n.job_id = r.id
                  AND n.title IN ('Still on for tomorrow?', 'Still on for today?', 'Confirm you''ll be there', 'Please confirm')),
              GREATEST(r.starts_at - interval '24 hours', r.accepted_at, r.helper_confirmed_at),
              v_due) THEN
        INSERT INTO public.notifications (user_id, title, message, type, link, job_id)
        VALUES (r.helper_id, 'Confirm you''ll be there',
                'Open "' || COALESCE(r.title, 'the job') || '" and tap Confirm by ' || v_by || ', or the job is reposted to other Helprs.',
                'job_update', '/jobs?job=' || r.id::text, r.id);
        v_reminded := v_reminded + 1;
      END IF;
    EXCEPTION WHEN OTHERS THEN
      PERFORM set_config('app.repost_unconfirmed', '0', true);
      PERFORM public.log_cron_defect(
        'sweep_confirm_reminders_and_repost', r.id::text, SQLERRM,
        jsonb_build_object('job_id', r.id));
      RAISE NOTICE 'sweep_confirm_reminders_and_repost: job % failed: %', r.id, SQLERRM;
    END;
  END LOOP;
  RETURN jsonb_build_object('reminded', v_reminded, 'reposted', v_reposted);
END;
$fn$;

REVOKE ALL ON FUNCTION public.sweep_confirm_reminders_and_repost() FROM PUBLIC, anon, authenticated;
