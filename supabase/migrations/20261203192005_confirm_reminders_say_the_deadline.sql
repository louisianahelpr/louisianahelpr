-- Fix queue 1203 Q4-08 (deep audit 12-03, Jobs: confirming, date changes and reminders). Each function below is
-- restated from its NEWEST definition, changed only where a finding says:
--
--   backout_notice_text            (20261008205730) JOB-239: the 'helper_unconfirmed' notice says what happens to the
--                                  poster's held payment.
--   sweep_confirm_reminders_and_repost (20261008205730)
--                                  JOB-244: each job in its own BEGIN/EXCEPTION block (log_cron_defect), so one bad
--                                  row no longer rolls back every reminder and repost; app.repost_unconfirmed is reset
--                                  on both paths.
--                                  JOB-617: the 3-hourly "Confirm you'll be there" waits for "Still on for tomorrow?"
--                                  (dayof_confirm_reminder_sent_at) or T-23h30m, so the two never land a minute apart.
--                                  JOB-239: at the repost the poster gets a bell + push row at once (the back-out
--                                  banner's own words), and the banner's 30-minute reminder does not double it.
--                                  JOB-612 (2)(5): the clock time of the deadline, and the real button words.
--   sweep_dayof_confirm_reminders  (20261203154839) JOB-241: no 24-hour "accept counts" grace (Q1570), and no
--                                  "Still on for tomorrow?" to an offer the Helpr has not accepted. JOB-612 (1) and
--                                  JOB-613: the deadline time, the Helpr's name, and that the app reposts (no
--                                  "line up a backup"). JOB-616: a job with no start time is warned 12 hours before
--                                  job-day midnight (10 hours before its 10 PM repost), and says "any time".
--                                  The crew pass 1c is unchanged (A3-51, JOB-605).
--   nudge_confirm                  (20261103042402) JOB-612 (3) and JOB-614: the Helpr's nudge names the deadline;
--                                  the poster's names the next step.
--   sweep_helpr_start_reminders    (20261120220306) JOB-612 (4)(7): "You have a job today" names the confirm
--                                  deadline (and drops the ask when the repost is under 10 minutes away);
--                                  "Time to head out" names the real button, I'm on my way.
--   expire_unanswered_schedule_changes (20261031023227) JOB-240: tells the asker only while the job is still booked
--                                  with them; a new AFTER UPDATE trigger closes a pending request when the job is
--                                  cancelled, reposted or its Helpr changes.
--   cron 'expire-offers-and-time-asks' (new, every 10 minutes at :06) JOB-173 + JOB-240: a lapsed offer and a lapsed
--                                  date/time request close within 10 minutes, not at the next hourly auto-expire-jobs
--                                  run (which keeps calling the two offer sweeps for the rest).
--
-- Titles are unchanged, so job_reminder_types, sms_kind_for and every dedupe list still match.
--   sms_kind_for                   (20261112075428) FTU-0242: the expired-listing notice is now titled "Job expired".
-- MONEY: none moves (copy only on the held-payment line). AUTHZ: none changes; every function keeps its grants.
-- Replay-safe: CREATE OR REPLACE, DROP TRIGGER IF EXISTS, ON CONFLICT, cron.schedule upserts by name.
-- Proof: src/test/pglite/confirmRemindersSayTheDeadline.pglite.mjs; guard src/test/fixQueue1203/q4-08.test.ts.

CREATE OR REPLACE FUNCTION public.backout_notice_text(p_kind text, p_actor text, p_title text)
RETURNS TABLE (title text, message text)
LANGUAGE sql
IMMUTABLE
SET search_path TO 'public'
AS $fn$
  SELECT
    CASE p_kind
      WHEN 'offer_declined' THEN 'Offer declined'
      WHEN 'offer_expired' THEN 'Offer expired'
      WHEN 'helper_cancelled' THEN 'Your Helpr cancelled'
      WHEN 'helper_unconfirmed' THEN 'Your Helpr didn''t confirm'
      ELSE 'Job cancelled'
    END,
    CASE p_kind
      WHEN 'offer_declined' THEN COALESCE(p_actor, 'The Helpr') || ' declined your offer for "' || COALESCE(p_title, 'your job') || '". It''s open to everyone again.'
      WHEN 'offer_expired' THEN 'Your offer for "' || COALESCE(p_title, 'your job') || '" expired without an answer. It''s open to everyone again.'
      WHEN 'helper_cancelled' THEN COALESCE(p_actor, 'Your Helpr') || ' cancelled "' || COALESCE(p_title, 'your job') || '" and won''t be coming. It''s open to everyone again.'
      -- JOB-239: what happens to the money.
      WHEN 'helper_unconfirmed' THEN COALESCE(p_actor, 'Your Helpr') || ' didn''t confirm "' || COALESCE(p_title, 'your job') || '", so we reposted it to other Helprs. Your payment stays held for whoever you hire next. If nobody is hired before the start, it comes back to you.'
      ELSE COALESCE(p_actor, 'The person who posted it') || ' cancelled "' || COALESCE(p_title, 'the job') || '". Don''t go.'
    END;
$fn$;
REVOKE ALL ON FUNCTION public.backout_notice_text(text, text, text) FROM PUBLIC, anon, authenticated;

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
  v_notice record;
  v_text record;
BEGIN
  FOR r IN
    SELECT j.id, j.title, j.customer_id, j.helper_id, j.dayof_confirm_reminder_sent_at,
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
      -- JOB-612: the deadline as a clock time ("Thu 7:00 AM"), the moment the repost happens.
      v_by := to_char((r.starts_at - interval '2 hours') AT TIME ZONE 'America/Chicago', 'FMDy FMHH12:MI AM');
      IF r.starts_at <= now() + interval '2 hours' THEN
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
                  'You didn''t confirm "' || COALESCE(r.title, 'the job') || '" by ' || v_by || ', so it was reposted to other Helprs. Don''t go. No strike.',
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
      -- JOB-617: "Still on for tomorrow?" (sweep_dayof_confirm_reminders) is the first ask; this one follows every
      -- 3 hours after it. The T-23h30m fallback keeps a Helpr that sweep skipped reminded.
      ELSIF (r.dayof_confirm_reminder_sent_at IS NOT NULL OR r.starts_at <= now() + interval '23 hours 30 minutes')
        AND NOT EXISTS (SELECT 1 FROM public.notifications n
                         WHERE n.user_id = r.helper_id AND n.job_id = r.id
                           AND n.title IN ('Still on for tomorrow?', 'Confirm you''ll be there', 'Please confirm')
                           AND n.created_at > now() - interval '3 hours') THEN
        INSERT INTO public.notifications (user_id, title, message, type, link, job_id)
        VALUES (r.helper_id, 'Confirm you''ll be there',
                'Tap "Confirm you''ll be at the job" on "' || COALESCE(r.title, 'the job') || '" by ' || v_by || ', or the job is reposted to other Helprs.',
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

CREATE OR REPLACE FUNCTION public.sweep_dayof_confirm_reminders()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  rec RECORD;
  total_pushed integer := 0;
  v_start timestamptz;
  v_member uuid;
  -- F477 (audit 11-10 W6): the job's day and time in the house style ("Wed, Nov 11 at 9:00 AM"), or the day alone when no time was set.
  v_when text;
  -- JOB-612: the confirm deadline as a clock time ("Thu 7:00 AM"): 2 hours before the start, job-day midnight when
  -- there is no start time (the repost sweep's own rule).
  v_by text;
  -- JOB-613: the Helpr's first name, never "your Helpr" when there is one.
  v_first text;
BEGIN
  -- Pass 1: window open — remind the unanswered parties.
  FOR rec IN
    SELECT j.id, j.title, j.customer_id, j.helper_id, j.date_needed, j.start_time,
           j.helper_confirmed_at, j.helper_dayof_confirmed_at, j.poster_confirmed_at,
           ((j.date_needed + COALESCE(j.start_time, '09:00'::time)) AT TIME ZONE 'America/Chicago') AS scheduled_start
    FROM public.jobs j
    WHERE j.dayof_confirm_reminder_sent_at IS NULL
      AND j.status = 'accepted'
      AND j.helper_id IS NOT NULL
      AND j.date_needed IS NOT NULL
      AND ((j.date_needed + COALESCE(j.start_time, '09:00'::time)) AT TIME ZONE 'America/Chicago')
            BETWEEN NOW() AND NOW() + INTERVAL '24 hours'
    ORDER BY (j.date_needed + j.start_time)
    LIMIT 100
  LOOP
    BEGIN
      v_start := rec.scheduled_start;
      v_when := CASE WHEN rec.start_time IS NULL THEN to_char(rec.date_needed, 'FMDy, FMMon FMDD')
                     ELSE public.continue_day_label(rec.date_needed, rec.start_time) END;
      v_by := to_char(((rec.date_needed + COALESCE(rec.start_time, '00:00'::time)) - interval '2 hours'), 'FMDy FMHH12:MI AM');
      SELECT NULLIF(split_part(COALESCE(public.member_display_name(p.full_name, NULL), ''), ' ', 1), '') INTO v_first
        FROM public.profiles p WHERE p.user_id = rec.helper_id;
      -- JOB-241: an accepted booking is reminded whenever it was accepted (accepting never counts as the day-of
      -- confirm, Q1570); an offer the Helpr has not accepted yet gets no "Still on for tomorrow?".
      IF rec.helper_dayof_confirmed_at IS NULL AND rec.helper_confirmed_at IS NOT NULL THEN
        INSERT INTO public.notifications (user_id, type, title, message, link, read, job_id)
        VALUES (rec.helper_id, 'job_update', 'Still on for tomorrow?',
                format('"%s" starts %s. Tap to confirm you''ll be there by %s, or the job is reposted to other Helprs.', rec.title, v_when, v_by),
                '/jobs?job=' || rec.id::text, false, rec.id);
        total_pushed := total_pushed + 1;
      END IF;
      IF rec.poster_confirmed_at IS NULL THEN
        INSERT INTO public.notifications (user_id, type, title, message, link, read, job_id)
        VALUES (rec.customer_id, 'job_update', 'Still on for tomorrow?',
                format('"%s" starts %s. Tap to confirm it''s still on so %s knows it''s a go.', rec.title, v_when, COALESCE(v_first, 'your Helpr')),
                '/posts?job=' || rec.id::text, false, rec.id);
        total_pushed := total_pushed + 1;
      END IF;
      UPDATE public.jobs SET dayof_confirm_reminder_sent_at = NOW() WHERE id = rec.id;
    EXCEPTION WHEN OTHERS THEN
      PERFORM public.log_cron_defect(
        'sweep_dayof_confirm_reminders', format('p1:%s', rec.id), SQLERRM,
        jsonb_build_object('pass', 1, 'job_id', rec.id));
      RAISE NOTICE 'sweep_dayof_confirm_reminders p1: job % failed: %', rec.id, SQLERRM;
    END;
  END LOOP;

  -- Pass 1c (Q728): a CREW. No lead (Q407), so the single pass above never
  -- matches it (helper_id IS NULL): every hired member who has not confirmed
  -- for the day is reminded on their own roster row, and the poster once.
  -- Same window, same grace (a member hired inside the window is not
  -- reminded), same one-per-job stamp. A crew still staffing ('open' with
  -- members) is booked for the members already hired.
  FOR rec IN
    SELECT j.id, j.title, j.customer_id, j.poster_confirmed_at, j.date_needed, j.start_time,
           ((j.date_needed + COALESCE(j.start_time, '09:00'::time)) AT TIME ZONE 'America/Chicago') AS scheduled_start
    FROM public.jobs j
    WHERE j.dayof_confirm_reminder_sent_at IS NULL
      AND j.is_group_job IS TRUE
      AND j.status IN ('open', 'accepted')
      AND j.date_needed IS NOT NULL
      AND EXISTS (SELECT 1 FROM public.group_job_helpers g WHERE g.job_id = j.id AND g.helper_id IS NOT NULL)
      AND ((j.date_needed + COALESCE(j.start_time, '09:00'::time)) AT TIME ZONE 'America/Chicago')
            BETWEEN NOW() AND NOW() + INTERVAL '24 hours'
    ORDER BY (j.date_needed + j.start_time)
    LIMIT 100
  LOOP
    BEGIN
      v_start := rec.scheduled_start;
      v_when := CASE WHEN rec.start_time IS NULL THEN to_char(rec.date_needed, 'FMDy, FMMon FMDD')
                     ELSE public.continue_day_label(rec.date_needed, rec.start_time) END;
      FOR v_member IN
        SELECT g.helper_id FROM public.group_job_helpers g
         WHERE g.job_id = rec.id AND g.helper_id IS NOT NULL
           AND g.helper_dayof_confirmed_at IS NULL
           AND (g.helper_confirmed_at IS NULL OR v_start - g.helper_confirmed_at > INTERVAL '24 hours')
      LOOP
        -- JOB-605: a heads-up, not an ask (a crew owes no day-of confirm, A3-51).
        INSERT INTO public.notifications (user_id, type, title, message, link, read, job_id)
        VALUES (v_member, 'job_update', 'Your crew job is tomorrow',
                format('"%s" starts %s. Nothing to confirm. Just tap I''m on my way when you leave.', rec.title, v_when),
                '/jobs?job=' || rec.id::text, false, rec.id);
        total_pushed := total_pushed + 1;
      END LOOP;
      IF rec.poster_confirmed_at IS NULL AND rec.customer_id IS NOT NULL THEN
        INSERT INTO public.notifications (user_id, type, title, message, link, read, job_id)
        VALUES (rec.customer_id, 'job_update', 'Your crew comes tomorrow',
                format('"%s" starts %s. You''ll see each Helpr on the job as they head out and arrive.', rec.title, v_when),
                '/posts?job=' || rec.id::text, false, rec.id);
        total_pushed := total_pushed + 1;
      END IF;
      UPDATE public.jobs SET dayof_confirm_reminder_sent_at = NOW() WHERE id = rec.id;
    EXCEPTION WHEN OTHERS THEN
      PERFORM public.log_cron_defect(
        'sweep_dayof_confirm_reminders', format('p1c:%s', rec.id), SQLERRM,
        jsonb_build_object('pass', '1c', 'job_id', rec.id));
      RAISE NOTICE 'sweep_dayof_confirm_reminders p1c: job % failed: %', rec.id, SQLERRM;
    END;
  END LOOP;

  -- Pass 2: T-12h and the helper still hasn't answered — alert the poster.
  -- JOB-241: any accepted booking (no 24-hour grace). JOB-616: a job with no start time is measured from job-day
  -- midnight (its repost is at 10 PM the night before), not a made-up 9:00 AM.
  FOR rec IN
    SELECT j.id, j.title, j.customer_id, j.helper_id, j.date_needed, j.start_time
    FROM public.jobs j
    WHERE j.dayof_unanswered_poster_alert_sent_at IS NULL
      AND j.status = 'accepted'
      AND j.helper_id IS NOT NULL
      AND j.date_needed IS NOT NULL
      AND j.helper_dayof_confirmed_at IS NULL
      AND j.helper_confirmed_at IS NOT NULL
      AND ((j.date_needed + COALESCE(j.start_time, '00:00'::time)) AT TIME ZONE 'America/Chicago')
            BETWEEN NOW() AND NOW() + INTERVAL '12 hours'
    ORDER BY (j.date_needed + j.start_time)
    LIMIT 100
  LOOP
    BEGIN
      v_by := to_char(((rec.date_needed + COALESCE(rec.start_time, '00:00'::time)) - interval '2 hours'), 'FMDy FMHH12:MI AM');
      SELECT NULLIF(split_part(COALESCE(public.member_display_name(p.full_name, NULL), ''), ' ', 1), '') INTO v_first
        FROM public.profiles p WHERE p.user_id = rec.helper_id;
      v_first := COALESCE(v_first, 'your Helpr');
      -- JOB-613: names the Helpr and the deadline, and says the app reposts (there is no "backup" to line up, and
      -- cancelling inside 24 hours can cost a fee the poster never needed to pay).
      INSERT INTO public.notifications (user_id, type, title, message, link, read, job_id)
      VALUES (rec.customer_id, 'warning', 'Your Helpr hasn''t confirmed yet',
              CASE WHEN rec.start_time IS NULL
                THEN format('"%s" is tomorrow (any time) and %s hasn''t confirmed yet. Message %s from the job. If %s doesn''t confirm by %s, we''ll repost your job so other Helprs can apply. No need to cancel.',
                            rec.title, v_first, v_first, v_first, v_by)
                ELSE format('"%s" starts %s and %s hasn''t confirmed yet. Message %s from the job. If %s doesn''t confirm by %s, we''ll repost your job so other Helprs can apply. No need to cancel.',
                            rec.title, public.continue_day_label(rec.date_needed, rec.start_time), v_first, v_first, v_first, v_by)
              END,
              '/posts?job=' || rec.id::text, false, rec.id);
      UPDATE public.jobs SET dayof_unanswered_poster_alert_sent_at = NOW() WHERE id = rec.id;
      total_pushed := total_pushed + 1;
    EXCEPTION WHEN OTHERS THEN
      PERFORM public.log_cron_defect(
        'sweep_dayof_confirm_reminders', format('p2:%s', rec.id), SQLERRM,
        jsonb_build_object('pass', 2, 'job_id', rec.id));
      RAISE NOTICE 'sweep_dayof_confirm_reminders p2: job % failed: %', rec.id, SQLERRM;
    END;
  END LOOP;

  -- Pass 2c (Q728) is gone (JOB-605): it told every crew poster "not everyone on the crew has confirmed" at T-12h,
  -- but a crew has no day-of confirm to give, so it was a false alarm on every crew.

  RETURN total_pushed;
EXCEPTION WHEN OTHERS THEN
  PERFORM public.log_cron_defect(
    'sweep_dayof_confirm_reminders', 'run', SQLERRM,
    jsonb_build_object('phase', 'scan', 'pushed_before_failure', total_pushed));
  RETURN total_pushed;
END;
$function$;

CREATE OR REPLACE FUNCTION public.nudge_confirm(p_job_id uuid)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $fn$
DECLARE
  v_job public.jobs;
  v_uid uuid := auth.uid();
  v_target uuid;
  v_sender text;
  v_owes boolean;
  v_by text;
BEGIN
  SELECT * INTO v_job FROM public.jobs WHERE id = p_job_id;
  IF v_job.id IS NULL THEN
    RAISE EXCEPTION 'job_not_found' USING ERRCODE = 'PT404';
  END IF;
  IF v_uid IS NULL OR (v_uid IS DISTINCT FROM v_job.customer_id AND v_uid IS DISTINCT FROM v_job.helper_id) THEN
    RAISE EXCEPTION 'not_a_party' USING ERRCODE = '42501';
  END IF;
  -- A restricted account sends nobody anything (the ban gate, Q281).
  IF public.is_caller_banned() THEN
    RETURN 'account_restricted';
  END IF;
  IF v_job.status::text <> 'accepted' OR v_job.helper_id IS NULL OR v_job.helper_confirmed_at IS NULL THEN
    RETURN 'not_booked';
  END IF;
  v_target := CASE WHEN v_uid = v_job.customer_id THEN v_job.helper_id ELSE v_job.customer_id END;
  v_owes := CASE WHEN v_target = v_job.helper_id THEN v_job.helper_dayof_confirmed_at IS NULL ELSE v_job.poster_confirmed_at IS NULL END;
  IF NOT v_owes THEN
    RETURN 'already_confirmed';
  END IF;
  -- Once per 2 hours per job per sender: the notifications row is the record.
  IF EXISTS (SELECT 1 FROM public.notifications n
              WHERE n.user_id = v_target AND n.job_id = p_job_id AND n.title = 'Please confirm'
                AND n.created_at > now() - interval '2 hours') THEN
    RETURN 'too_soon';
  END IF;
  SELECT COALESCE(NULLIF(split_part(COALESCE(public.member_display_name(p.full_name, NULL), ''), ' ', 1), ''), 'They') INTO v_sender
    FROM public.profiles p WHERE p.user_id = v_uid;
  -- JOB-612 (3): the deadline as a clock time, 2 hours before the start (job-day midnight with no start time).
  v_by := to_char(((v_job.date_needed + COALESCE(v_job.start_time, '00:00'::time)) - interval '2 hours'), 'FMDy FMHH12:MI AM');
  INSERT INTO public.notifications (user_id, title, message, type, link, job_id)
  VALUES (
    v_target, 'Please confirm',
    CASE WHEN v_target = v_job.helper_id
      THEN COALESCE(v_sender, 'They') || ' asked you to confirm you''ll be at "' || COALESCE(v_job.title, 'the job') || '". Confirm by '
           || v_by || ', or the job is reposted to other Helprs.'
      -- JOB-614: every Jobs notice ends with the next step (owner 11-01).
      ELSE COALESCE(v_sender, 'They') || ' asked you to confirm "' || COALESCE(v_job.title, 'the job') || '" is still on. Next: tap Confirm it''s still on so '
           || COALESCE(NULLIF(v_sender, 'They'), 'your Helpr') || ' knows to come.'
    END,
    'job_update',
    CASE WHEN v_target = v_job.customer_id THEN '/posts?job=' ELSE '/jobs?job=' END || p_job_id::text,
    p_job_id
  );
  RETURN 'sent';
END;
$fn$;
REVOKE ALL ON FUNCTION public.nudge_confirm(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.nudge_confirm(uuid) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.sweep_helpr_start_reminders(p_now timestamptz DEFAULT NULL)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $fn$
DECLARE
  v_now timestamptz := COALESCE(p_now, now());
  v_local timestamp := (COALESCE(p_now, now()) AT TIME ZONE 'America/Chicago');
  rec RECORD;
  v_kind text;
  v_title text;
  v_message text;
  v_merged boolean;
  v_claimed integer;
  total_sent integer := 0;
BEGIN
  FOR rec IN
    WITH hired AS (
      -- Solo: the job's current Helpr.
      -- CHANGED (owner 2026-11-20, 20261120205350): the street address only once the Helpr accepted the offer
      -- (helper_confirmed_at); before that, the masked area (town), as every other read the offered Helpr gets.
      SELECT j.id AS job_id, j.helper_id AS user_id, j.title,
             CASE WHEN j.helper_confirmed_at IS NOT NULL THEN j.location ELSE public.mask_job_location(j.location) END AS location,
             j.date_needed, j.start_time,
             (j.helper_on_the_way_at IS NOT NULL OR j.helper_arrived_at IS NOT NULL) AS left_already,
             -- Reposted at start - 2h if still true (sweep_confirm_reminders_and_repost).
             (j.helper_confirmed_at IS NOT NULL AND j.helper_dayof_confirmed_at IS NULL
              AND j.is_group_job IS NOT TRUE AND j.parent_job_id IS NULL
              AND NOT public.job_posted_by_seed(j.customer_id)) AS owes_dayof
        FROM public.jobs j
       WHERE j.status = 'accepted'
         AND j.helper_id IS NOT NULL
         AND j.date_needed IS NOT NULL
         AND j.start_time IS NOT NULL
      UNION ALL
      -- Crew: every current member.
      -- CHANGED (owner 2026-11-20): a crew member's street address only once they confirmed their seat.
      SELECT j.id, g.helper_id, j.title,
             CASE WHEN g.helper_confirmed_at IS NOT NULL THEN j.location ELSE public.mask_job_location(j.location) END,
             j.date_needed, j.start_time,
             (g.helper_on_the_way_at IS NOT NULL OR g.helper_arrived_at IS NOT NULL),
             false
        FROM public.jobs j
        JOIN public.group_job_helpers g ON g.job_id = j.id AND g.helper_id IS NOT NULL
       WHERE j.is_group_job IS TRUE
         AND j.status IN ('open', 'accepted')
         AND j.date_needed IS NOT NULL
         AND j.start_time IS NOT NULL
    ), timed AS (
      -- Q2485: the head-out lead is the Helpr's measured drive time (helpr_travel_estimates, written by the
      -- helpr-travel-estimates cron from Apple Maps), else the owner's no-estimate rule: 30 minutes.
      SELECT h.*, ((h.date_needed + h.start_time) AT TIME ZONE 'America/Chicago') AS starts_at,
             COALESCE((SELECT greatest(5, e.minutes) FROM public.helpr_travel_estimates e
                        WHERE e.job_id = h.job_id AND e.user_id = h.user_id AND e.minutes <= 120), 30) AS lead_minutes
        FROM hired h
    )
    SELECT t.*, k.kind,
           -- The 2-hour reminder is due now or within 15 minutes, or already went out.
           ((v_now >= t.starts_at - interval '135 minutes'
             AND v_now <  t.starts_at - interval '105 minutes'
             AND NOT t.owes_dayof)
            OR EXISTS (SELECT 1 FROM public.helpr_start_reminder_sends s2
                        WHERE s2.job_id = t.job_id AND s2.user_id = t.user_id
                          AND s2.kind = 'two_hours' AND NOT s2.merged)) AS two_hours_near
      FROM timed t
      CROSS JOIN LATERAL (VALUES
        -- 2 hours before, never early, up to 15 minutes late (cron runs every 5),
        -- and never to a Helpr whose job is being reposted for no day-of confirm.
        (CASE WHEN v_now >= t.starts_at - interval '2 hours'
               AND v_now <  t.starts_at - interval '105 minutes'
               AND NOT t.owes_dayof THEN 'two_hours' END),
        -- 8 AM Central on the job day, for a 10 AM or later start, until 9 AM.
        (CASE WHEN v_local::date = t.date_needed
               AND v_local::time >= time '08:00' AND v_local::time < time '09:00'
               AND t.start_time >= time '10:00' THEN 'morning_of' END),
        -- Start minus the drive time (30 minutes with no estimate), until the
        -- start, while the Helpr has not tapped On my way or arrived.
        (CASE WHEN v_now >= t.starts_at - make_interval(mins => t.lead_minutes)
               AND v_now <  t.starts_at
               AND NOT t.left_already THEN 'head_out' END)
      ) AS k(kind)
     WHERE k.kind IS NOT NULL
       AND NOT EXISTS (SELECT 1 FROM public.helpr_start_reminder_sends s
                        WHERE s.job_id = t.job_id AND s.user_id = t.user_id AND s.kind = k.kind)
     ORDER BY t.starts_at
     LIMIT 300
  LOOP
    BEGIN
      v_kind := rec.kind;
      v_merged := false;
      IF v_kind = 'head_out' AND rec.lead_minutes BETWEEN 30 AND 35 THEN
        -- Never two at once: Starting soon (sent 30-35 minutes before) carries it while that switch is on
        -- (no preferences row = the defaults = on). A head-out due at any other moment (a longer drive heads out
        -- earlier, a short one later) is its own reminder: never trim a Helpr reminder (owner rule).
        SELECT COALESCE((SELECT p.remind_starting_soon FROM public.notification_preferences p WHERE p.user_id = rec.user_id), true)
          INTO v_merged;
      ELSIF v_kind = 'morning_of' AND rec.two_hours_near THEN
        -- Never two at once: the 2-hour reminder carries the day while that switch is on.
        SELECT COALESCE((SELECT p.remind_two_hours FROM public.notification_preferences p WHERE p.user_id = rec.user_id), true)
          INTO v_merged;
      END IF;

      INSERT INTO public.helpr_start_reminder_sends (job_id, user_id, kind, merged, sent_at)
      VALUES (rec.job_id, rec.user_id, v_kind, v_merged, v_now)
      ON CONFLICT (job_id, user_id, kind) DO NOTHING;
      GET DIAGNOSTICS v_claimed = ROW_COUNT;
      IF v_claimed = 0 OR v_merged THEN
        CONTINUE;
      END IF;

      IF v_kind = 'two_hours' THEN
        v_title := 'Your job starts in 2 hours';
        v_message := CASE WHEN NULLIF(btrim(rec.location), '') IS NULL
          THEN format('"%s" starts at %s. Tap for directions.', rec.title, to_char(rec.date_needed + rec.start_time, 'FMHH12:MI AM'))
          ELSE format('"%s" starts at %s at %s. Tap for directions.', rec.title, to_char(rec.date_needed + rec.start_time, 'FMHH12:MI AM'), rec.location) END;
      ELSIF v_kind = 'morning_of' THEN
        v_title := 'You have a job today';
        -- A Helpr who still owes the day-of confirm is asked for it (lead 2026-10-30), with the deadline (JOB-612 (4)).
        -- When the repost is under 10 minutes away the ask is dropped: it would land with the repost itself.
        v_message := CASE WHEN rec.owes_dayof AND rec.starts_at - interval '2 hours' > v_now + interval '10 minutes'
          THEN format('You have a job today at %s: "%s". Confirm you''ll be there by %s, or the job is reposted to other Helprs.',
                      to_char(rec.date_needed + rec.start_time, 'FMHH12:MI AM'), rec.title,
                      to_char(rec.date_needed + rec.start_time - interval '2 hours', 'FMHH12:MI AM'))
          ELSE format('You have a job today at %s: "%s".', to_char(rec.date_needed + rec.start_time, 'FMHH12:MI AM'), rec.title) END;
      ELSE
        v_title := 'Time to head out';
        -- JOB-612 (7): the button reads "I'm on my way".
        v_message := format('"%s" starts in about %s minutes. Head out now and tap I''m on my way.', rec.title, rec.lead_minutes);
      END IF;

      -- A reminder the Helpr switched off is dropped by trg_notifications_reminder_choice (0 rows).
      INSERT INTO public.notifications (user_id, type, title, message, link, read, job_id)
      VALUES (rec.user_id, 'job_update', v_title, v_message, '/jobs?job=' || rec.job_id::text, false, rec.job_id);
      GET DIAGNOSTICS v_claimed = ROW_COUNT;
      total_sent := total_sent + v_claimed;
    EXCEPTION WHEN OTHERS THEN
      PERFORM public.log_cron_defect(
        'sweep_helpr_start_reminders', rec.kind || ':' || rec.job_id::text, SQLERRM,
        jsonb_build_object('job_id', rec.job_id, 'kind', rec.kind));
    END;
  END LOOP;
  RETURN total_sent;
EXCEPTION WHEN OTHERS THEN
  PERFORM public.log_cron_defect(
    'sweep_helpr_start_reminders', 'run', SQLERRM,
    jsonb_build_object('phase', 'scan', 'sent_before_failure', total_sent));
  RETURN total_sent;
END;
$fn$;
REVOKE ALL ON FUNCTION public.sweep_helpr_start_reminders(timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.sweep_helpr_start_reminders(timestamptz) TO service_role;

CREATE OR REPLACE FUNCTION public.expire_unanswered_schedule_changes()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_count integer := 0;
  r record;
  v_title text;
  v_customer uuid;
  v_status text;
  v_helper uuid;
  v_crew boolean;
BEGIN
  FOR r IN
    UPDATE public.job_schedule_change_requests q
       SET status = 'expired', decided_at = now()
     WHERE q.status = 'pending'
       AND q.expires_at <= now()
     RETURNING q.job_id, q.requested_by
  LOOP
    v_count := v_count + 1;
    CONTINUE WHEN r.requested_by IS NULL;
    SELECT j.title, j.customer_id, j.status::text, j.helper_id, COALESCE(j.is_group_job, false)
      INTO v_title, v_customer, v_status, v_helper, v_crew
      FROM public.jobs j WHERE j.id = r.job_id FOR SHARE;
    -- JOB-240: "the job stays at its original time" is only true of a job still booked with the person who asked.
    -- A cancelled or reposted job, or an asker who is no longer on it, already got the notice that says so.
    CONTINUE WHEN NOT (
      v_status = 'accepted' OR (v_crew AND v_status = 'open')
    );
    CONTINUE WHEN NOT (
      r.requested_by = v_customer OR r.requested_by = v_helper
      OR EXISTS (SELECT 1 FROM public.group_job_helpers g WHERE g.job_id = r.job_id AND g.helper_id = r.requested_by)
    );
    INSERT INTO public.notifications (user_id, title, message, type, link, job_id)
    VALUES (
      r.requested_by,
      'Your new time wasn''t answered',
      format('Nobody answered your request to move "%s" before it started, so the job stays at its original time.',
             COALESCE(v_title, 'your job')),
      'warning',
      CASE WHEN v_customer = r.requested_by THEN '/posts?job=' ELSE '/jobs?job=' END || r.job_id::text,
      r.job_id
    );
  END LOOP;
  RETURN v_count;
END;
$function$;

REVOKE ALL ON FUNCTION public.expire_unanswered_schedule_changes() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.expire_unanswered_schedule_changes() TO service_role;

-- JOB-240: a pending date/time request closes, with no notice of its own, the moment the job it would move is
-- cancelled, reposted or loses its Helpr (the cancel or back-out notice already says what happened).
CREATE OR REPLACE FUNCTION public.close_pending_schedule_changes_on_job_change()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  IF (OLD.status::text = 'accepted' AND NEW.status::text NOT IN ('accepted', 'in_progress'))
     OR (NEW.status::text = 'cancelled' AND OLD.status::text IS DISTINCT FROM 'cancelled')
     OR (OLD.helper_id IS NOT NULL AND NEW.helper_id IS DISTINCT FROM OLD.helper_id) THEN
    UPDATE public.job_schedule_change_requests
       SET status = 'expired', decided_at = now()
     WHERE job_id = NEW.id AND status = 'pending';
  END IF;
  RETURN NULL;
END;
$function$;
REVOKE ALL ON FUNCTION public.close_pending_schedule_changes_on_job_change() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_jobs_close_pending_schedule_changes ON public.jobs;
CREATE TRIGGER trg_jobs_close_pending_schedule_changes
  AFTER UPDATE OF status, helper_id ON public.jobs
  FOR EACH ROW
  EXECUTE FUNCTION public.close_pending_schedule_changes_on_job_change();

-- JOB-173 + JOB-240: lapsed offers and date/time requests close within 10 minutes. The hourly auto-expire-jobs run
-- still calls the two offer sweeps (it reopens and cancels the rest); this job only stops a lapsed offer from
-- locking the job for up to an hour. :01, :06, ... keeps it off the busy :00 / :03 / :04 minutes (Q786).
CREATE OR REPLACE FUNCTION public.expire_lapsed_offers_and_time_asks()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  RETURN jsonb_build_object(
    'offers', public.expire_unanswered_offers(),
    'direct_offers', public.expire_pending_direct_offers(),
    'time_asks', public.expire_unanswered_schedule_changes());
END;
$function$;
REVOKE ALL ON FUNCTION public.expire_lapsed_offers_and_time_asks() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.expire_lapsed_offers_and_time_asks() TO service_role;

DO $do$
BEGIN
  IF to_regclass('public.cron_work_expectations') IS NOT NULL THEN
    INSERT INTO public.cron_work_expectations (jobname, expected_max_gap, note, work_visibility, work_exempt_reason)
    VALUES ('expire-offers-and-time-asks', interval '30 minutes',
            'JOB-173 / JOB-240 (12-03): every 10 minutes (minute 6, 16, ...: the 5-minute slots were all at the per-minute start cap), ends offers and date/time requests whose answer window has passed, so a lapsed offer no longer locks the job until the hourly auto-expire-jobs run.',
            'exempt',
            'Most runs do nothing (no offer or request lapsed in the last 10 minutes): a run that changes nothing is the healthy state.')
    ON CONFLICT (jobname) DO UPDATE SET expected_max_gap = EXCLUDED.expected_max_gap, note = EXCLUDED.note,
      work_visibility = EXCLUDED.work_visibility, work_exempt_reason = EXCLUDED.work_exempt_reason;
  END IF;

  IF EXISTS (SELECT 1 FROM pg_namespace WHERE nspname = 'cron') THEN
    PERFORM cron.schedule('expire-offers-and-time-asks', '6-59/10 * * * *',
                          $c$SELECT public.cron_record_work('expire-offers-and-time-asks', to_jsonb(public.expire_lapsed_offers_and_time_asks()));$c$);
  END IF;
END
$do$;

-- JOB-612 (6): the Settings line for this reminder says when it comes and what happens (np.jr.d.confirm_be_there).
DO $do$
BEGIN
  IF to_regclass('public.job_reminder_types') IS NOT NULL THEN
    UPDATE public.job_reminder_types
       SET description = 'Every 3 hours from the day before until you confirm. If you still haven''t confirmed two hours before the start, the job is reposted to other Helprs.'
     WHERE kind = 'confirm_be_there';
  END IF;
END
$do$;

-- FTU-0242: sms_kind_for restated from its newest definition (20261112075428_shops_accept_reminders.sql) with one
-- change: auto-expire-jobs' expired-listing notice is now titled 'Job expired', and it texts as the old title did.
CREATE OR REPLACE FUNCTION public.sms_kind_for(p_type text, p_title text, p_job_id uuid)
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path TO 'public'
AS $fn$
  SELECT CASE
    -- Nearby / matching jobs are never texted (owner 2026-10-23). First, so nothing below can catch one.
    WHEN p_type = 'job_match' THEN NULL
    WHEN p_type = 'message' THEN 'message'
    -- Needs-you deadline reminders (owner 11-01 12:19 PM; 20261102002011): a step the member must take before a
    -- deadline. Jobs: approve the finished work (sweep_release_last_chance). Declutter: check out (the 24 h and 2 h
    -- checkout reminders), hand over (the 1-hour pickup reminder), answer an offer or a refund step
    -- (sweep_needs_you_reminders). Ahead of every catch-all.
    WHEN p_type IN ('warning', 'work_status') AND p_title = 'Please review the work' THEN 'needs_you'
    WHEN p_type = 'payment' AND p_title IN ('Check out within 24 hours', '2 hours left to check out') THEN 'needs_you'
    WHEN p_type = 'declutter_pickups' AND (p_title IN ('Porch pickup in 1 hour', 'Pickup in 1 hour')
                                           OR p_title LIKE 'Porch pickup at %' OR p_title LIKE 'Pickup at %') THEN 'needs_you'
    WHEN p_type = 'declutter_offers' AND p_title IN ('Answer the offer', 'Offer closes soon') THEN 'needs_you'
    WHEN p_type = 'declutter_refunds' AND p_title IN ('Answer the refund request', 'Refund request closes soon',
                                                      'Answer the refund offer', 'Refund offer closes soon') THEN 'needs_you'
    -- S016 (Shops audit 11-12): the shop's answer to a waiting order (sweep_needs_you_reminders). Ahead of the job offer
    -- row, which shares the 'new_offers' type.
    WHEN p_type = 'new_offers' AND p_title IN ('Answer the new order', 'Order drops soon') THEN 'needs_you'
    -- A job offer has an answer deadline (direct offer, or the hire offer).
    WHEN p_type = 'new_offers' AND p_title IN ('You got a direct job offer!', 'New job offer', '📋 New job offer!') THEN 'job_offer'
    WHEN p_type = 'info' AND p_title = '📋 New job offer!' THEN 'job_offer'
    WHEN p_type = 'application' AND p_title = 'New application' THEN 'application'
    WHEN p_type = 'job_update' AND p_title = 'Starting soon' THEN 'starting_soon'
    -- Q2483: the 2-hour and head-out start reminders are as time-critical as Starting soon.
    WHEN p_type = 'job_update' AND p_title IN ('Your job starts in 2 hours', 'Time to head out') THEN 'starting_soon'
    WHEN p_type = 'job_updates' AND p_title = 'New date or time requested' THEN 'reschedule'
    WHEN p_type IN ('warning', 'job_updates') AND p_title IN ('A dispute was opened', 'Job disputed') THEN 'dispute'
    WHEN p_type IN ('payment', 'warning', 'job_updates') AND p_title IN ('Job cancelled', 'Job cancelled — you''ll be compensated') THEN 'job_cancelled'
    WHEN p_type IN ('warning', 'job_updates') AND p_title = 'Your Helpr cancelled' THEN 'job_cancelled'
    -- FTU-0242: the expired-listing notice's title is now 'Job expired' (auto-expire-jobs); old rows keep the old one.
    WHEN p_type = 'job_updates' AND p_title IN ('Job auto-cancelled', 'Job expired') THEN 'job_cancelled'
    WHEN p_type = 'warning' AND p_title IN ('Your payout didn''t go through', 'Payout account needs attention',
                                            'Payment failed', 'Your bank payment failed', 'Job payment failed')
      THEN 'money_problem'
    WHEN p_type = 'payment' AND p_title = 'A refund didn''t go through' THEN 'money_problem'
    WHEN p_type = 'financial_alerts' AND p_title IN ('Payout account required', 'We couldn''t send your payout') THEN 'money_problem'
    -- Back-out reminders moved from 'warning' to 'job_updates' and are still never texted: ahead of the catch-all.
    WHEN p_type = 'job_updates' AND p_title IN ('Offer declined', 'Offer expired', 'Your Helpr didn''t confirm',
                                                'Your Helpr hasn''t confirmed yet', 'A Helpr on your crew hasn''t confirmed yet',
                                                'A crew Helpr hasn''t confirmed yet')
      THEN NULL
    -- Other updates on the member's own job.
    WHEN p_type IN ('job_updates', 'job_update', 'work_status', 'expired') AND p_job_id IS NOT NULL THEN 'job_update'
    WHEN p_type IN ('info', 'success') AND p_job_id IS NOT NULL THEN 'job_update'
    ELSE NULL
  END;
$fn$;

REVOKE ALL ON FUNCTION public.sms_kind_for(text, text, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.sms_kind_for(text, text, uuid) TO service_role;
