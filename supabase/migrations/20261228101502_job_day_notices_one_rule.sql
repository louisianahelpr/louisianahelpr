-- JWO-02, 03, 07, 19, 22, 24, 25, 32, 33 (audit 2026-12-27): the notices around a job's day follow one table of
-- stages (docs/JOB-STAGES.md) instead of each working it out alone.
--
-- WHAT WAS WRONG
--   JWO-02  A visit of a repeating job is never reposted, but two notices promised it.
--   JWO-03  Two notices named "2 hours before the start" as the confirm deadline for everyone. Someone hired later than
--           that has another deadline, or none (the repost sweep's own rule).
--   JWO-07  An agreed come-back ("I'll come back and finish" instead of a refund) got no reminder, and its notice said
--           both people would confirm the day before, which never happens on a job under way.
--   JWO-19  "Pick your visit dates" named a place that does not exist.
--   JWO-22  A no-show on one visit told everyone the date was open to pick up, after its start had passed.
--   JWO-24  One check-in the phone could not prove told the poster "has arrived", and a near miss told them twice.
--   JWO-25  Start reminders went to people who had not said yes, and stopped for a crew once one member set out.
--   JWO-32, JWO-33  "asked for a fix" and most crew notices were never emailed.
--
-- MONEY: no fee, strike or payment time changes, and nobody new can be reported as a no-show (JWO-05 is a follow-up:
-- docs/JOB-STAGES.md). AUTHZ: two new functions, service role only.
-- REPLAY-SAFE: CREATE OR REPLACE, and rewrites that find their own text on a replay.
-- Proof: src/test/pglite/jobDayNoticesOneRule.pglite.mjs. Guard: src/test/jobDayNoticesOneRule.test.ts.

-- ── 1. THE CONFIRM DEADLINE, ONCE ───────────────────────────────────────────
-- sweep_confirm_reminders_and_repost's own arithmetic (v_due and v_late), as a function the notices can ask.
--   due       2 hours before the start, or an hour after the hire when that is later, never past the start
--   has_due   there is such a deadline: not for someone hired, or whose time was moved, in the last 2.5 hours
--   reposts   missing it reposts the job: never a crew, never a visit of a repeating job
CREATE OR REPLACE FUNCTION public.job_confirm_rule(p_job_id uuid)
RETURNS TABLE(due timestamptz, has_due boolean, reposts boolean)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
  SELECT d.due,
         d.due < d.starts_at AND NOT d.late,
         d.due < d.starts_at AND NOT d.late AND d.is_group_job IS NOT TRUE AND d.parent_job_id IS NULL
    FROM (
      SELECT s.*,
             LEAST(s.starts_at, GREATEST(s.starts_at - interval '2 hours',
                                         COALESCE(s.accepted_at + interval '1 hour', s.starts_at - interval '2 hours'))) AS due,
             COALESCE(GREATEST(s.helper_confirmed_at, s.accepted_at) > s.starts_at - interval '2 hours 30 minutes', false)
               OR EXISTS (SELECT 1 FROM public.job_schedule_change_requests c
                           WHERE c.job_id = s.id AND c.status = 'accepted'
                             AND c.decided_at > s.starts_at - interval '2 hours 30 minutes') AS late
        FROM (SELECT j.id, j.is_group_job, j.parent_job_id, j.accepted_at, j.helper_confirmed_at,
                     (j.date_needed + COALESCE(j.start_time, '00:00'::time)) AT TIME ZONE 'America/Chicago' AS starts_at
                FROM public.jobs j
               WHERE j.id = p_job_id AND j.date_needed IS NOT NULL) s
    ) d;
$fn$;
REVOKE ALL ON FUNCTION public.job_confirm_rule(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.job_confirm_rule(uuid) TO service_role;

-- ── 2. THE DAY-BEFORE AND SAME-DAY ASKS ─────────────────────────────────────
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
  -- JOB-612: the confirm deadline as a clock time ("Thu 7:00 AM"). CHANGED 20261228101502 (JWO-02, JWO-03): from
  -- job_confirm_rule, NULL when there is none; v_reposts says whether missing it reposts the job.
  v_by text;
  v_due timestamptz;
  v_reposts boolean;
  v_today boolean;
  v_title text;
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
      -- CHANGED 20261217110330 (JOB-250): a job that is TODAY in Louisiana (a same-day booking, a re-hire after a repost,
      -- a move) is asked "Still on for today?"; the body names the day either way.
      v_title := CASE WHEN rec.date_needed = (now() AT TIME ZONE 'America/Chicago')::date
                      THEN 'Still on for today?' ELSE 'Still on for tomorrow?' END;
      v_when := CASE WHEN rec.start_time IS NULL THEN to_char(rec.date_needed, 'FMDy, FMMon FMDD')
                     ELSE public.continue_day_label(rec.date_needed, rec.start_time) END;
      SELECT r.due, r.reposts,
             CASE WHEN r.has_due AND r.due > now() THEN to_char(r.due AT TIME ZONE 'America/Chicago', 'FMDy FMHH12:MI AM') END
        INTO v_due, v_reposts, v_by
        FROM public.job_confirm_rule(rec.id) r;
      SELECT NULLIF(split_part(COALESCE(public.member_display_name(p.full_name, NULL), ''), ' ', 1), '') INTO v_first
        FROM public.profiles p WHERE p.user_id = rec.helper_id;
      -- JOB-241: an accepted booking is reminded whenever it was accepted (accepting never counts as the day-of
      -- confirm, Q1570); an offer the Helpr has not accepted yet gets no "Still on for tomorrow?".
      -- JOB-617 (review): a Helpr hired inside the window (or on a job with no start time) can already have the
      -- 3-hourly "Confirm you'll be there", or the poster's "Please confirm" nudge, from the last 3 hours. Then this
      -- ask would say the same thing again minutes later, so it is skipped (the job is still stamped below).
      IF rec.helper_dayof_confirmed_at IS NULL AND rec.helper_confirmed_at IS NOT NULL
         AND NOT EXISTS (SELECT 1 FROM public.notifications n
                          WHERE n.user_id = rec.helper_id AND n.job_id = rec.id
                            AND n.title IN ('Confirm you''ll be there', 'Please confirm')
                            AND n.created_at > now() - interval '3 hours') THEN
        INSERT INTO public.notifications (user_id, type, title, message, link, read, job_id)
        VALUES (rec.helper_id, 'job_update', v_title,
                CASE WHEN v_by IS NOT NULL AND v_reposts
                     THEN format('"%s" starts %s. Tap to confirm you''ll be there by %s, or the job is reposted to other Helprs.', rec.title, v_when, v_by)
                     WHEN v_by IS NOT NULL
                     THEN format('"%s" starts %s. Tap to confirm you''ll be there by %s.', rec.title, v_when, v_by)
                     ELSE format('"%s" starts %s. Tap to confirm you''ll be there.', rec.title, v_when) END,
                '/jobs?job=' || rec.id::text, false, rec.id);
        total_pushed := total_pushed + 1;
      END IF;
      IF rec.poster_confirmed_at IS NULL THEN
        INSERT INTO public.notifications (user_id, type, title, message, link, read, job_id)
        VALUES (rec.customer_id, 'job_update', v_title,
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
      -- ADDED 20261228101502: the day it is, as the one-Helpr ask above (JOB-250).
      v_today := rec.date_needed = (now() AT TIME ZONE 'America/Chicago')::date;
      v_when := CASE WHEN rec.start_time IS NULL THEN to_char(rec.date_needed, 'FMDy, FMMon FMDD')
                     ELSE public.continue_day_label(rec.date_needed, rec.start_time) END;
      FOR v_member IN
        SELECT g.helper_id FROM public.group_job_helpers g
         WHERE g.job_id = rec.id AND g.helper_id IS NOT NULL
           AND g.helper_dayof_confirmed_at IS NULL
           -- CHANGED 20261228101502 (JWO-25): only someone who said yes to their spot. An unanswered offer has its own
           -- "Answer your job offer" reminders.
           AND v_start - g.helper_confirmed_at > INTERVAL '24 hours'
      LOOP
        -- JOB-605: a heads-up, not an ask (a crew owes no day-of confirm, A3-51).
        INSERT INTO public.notifications (user_id, type, title, message, link, read, job_id)
        VALUES (v_member, 'job_update', CASE WHEN v_today THEN 'You have a job today' ELSE 'Your crew job is tomorrow' END,
                format('"%s" starts %s. Nothing to confirm. Just tap I''m on my way when you leave.', rec.title, v_when),
                '/jobs?job=' || rec.id::text, false, rec.id);
        total_pushed := total_pushed + 1;
      END LOOP;
      IF rec.poster_confirmed_at IS NULL AND rec.customer_id IS NOT NULL THEN
        INSERT INTO public.notifications (user_id, type, title, message, link, read, job_id)
        VALUES (rec.customer_id, 'job_update', CASE WHEN v_today THEN 'Your crew comes today' ELSE 'Your crew comes tomorrow' END,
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
  -- CHANGED 20261228101502 (JWO-03): never in the first hour after the hire; that hour is the Helpr's to answer in.
  FOR rec IN
    SELECT j.id, j.title, j.customer_id, j.helper_id, j.date_needed, j.start_time, j.parent_job_id
    FROM public.jobs j
    WHERE j.dayof_unanswered_poster_alert_sent_at IS NULL
      AND j.status = 'accepted'
      AND j.helper_id IS NOT NULL
      AND j.date_needed IS NOT NULL
      AND j.helper_dayof_confirmed_at IS NULL
      AND j.helper_confirmed_at IS NOT NULL
      AND GREATEST(j.helper_confirmed_at, j.accepted_at) <= now() - interval '1 hour'
      AND ((j.date_needed + COALESCE(j.start_time, '00:00'::time)) AT TIME ZONE 'America/Chicago')
            BETWEEN NOW() AND NOW() + INTERVAL '12 hours'
    ORDER BY (j.date_needed + j.start_time)
    LIMIT 100
  LOOP
    BEGIN
      SELECT r.reposts,
             CASE WHEN r.has_due AND r.due > now() THEN to_char(r.due AT TIME ZONE 'America/Chicago', 'FMDy FMHH12:MI AM') END
        INTO v_reposts, v_by
        FROM public.job_confirm_rule(rec.id) r;
      -- The deadline is gone and the next repost run (every 5 minutes) reopens the job and says so itself.
      CONTINUE WHEN v_reposts AND v_by IS NULL;
      SELECT NULLIF(split_part(COALESCE(public.member_display_name(p.full_name, NULL), ''), ' ', 1), '') INTO v_first
        FROM public.profiles p WHERE p.user_id = rec.helper_id;
      v_first := COALESCE(v_first, 'your Helpr');
      v_when := CASE WHEN rec.start_time IS NULL THEN 'is tomorrow (any time)'
                     ELSE 'starts ' || public.continue_day_label(rec.date_needed, rec.start_time) END;
      -- JOB-613: names the Helpr and the deadline, and says the app reposts (there is no "backup" to line up, and
      -- cancelling inside 24 hours can cost a fee the poster never needed to pay).
      -- CHANGED 20261228101502 (JWO-02, JWO-03): only a job that WILL be reposted says so. A visit, or a Helpr hired
      -- close to the start, stays booked, so the poster is told that, and to message them.
      INSERT INTO public.notifications (user_id, type, title, message, link, read, job_id)
      VALUES (rec.customer_id, 'warning', 'Your Helpr hasn''t confirmed yet',
              CASE WHEN v_by IS NOT NULL AND v_reposts
                THEN format('"%s" %s and %s hasn''t confirmed yet. Message %s from the job. If %s doesn''t confirm by %s, we''ll repost your job so other Helprs can apply. No need to cancel.',
                            rec.title, v_when, v_first, v_first, v_first, v_by)
                ELSE format('"%s" %s and %s hasn''t confirmed yet. They''re still booked. Message %s from the job to make sure they''re coming.',
                            rec.title, v_when, v_first, v_first)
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

  -- Pass 3, ADDED 20261228101502 (JWO-02): the follow-up asks for a VISIT of a repeating job. The repost sweep sends
  -- them for every other job and skips visits (it must never repost one), so a visit's Helpr was asked once. Same
  -- title, same hours (confirm_ask_is_due), no repost in the words. In the last 2 hours: every 30 minutes, as there.
  FOR rec IN
    SELECT j.id, j.title, j.helper_id, j.accepted_at, j.helper_confirmed_at,
           (j.date_needed + COALESCE(j.start_time, '00:00'::time)) AT TIME ZONE 'America/Chicago' AS starts_at
      FROM public.jobs j
     WHERE j.status = 'accepted'
       AND j.parent_job_id IS NOT NULL
       AND j.is_group_job IS NOT TRUE
       AND j.helper_id IS NOT NULL
       AND j.helper_confirmed_at IS NOT NULL
       AND j.helper_dayof_confirmed_at IS NULL
       AND j.dayof_confirm_reminder_sent_at IS NOT NULL
       AND j.date_needed IS NOT NULL
       AND (j.date_needed + COALESCE(j.start_time, '00:00'::time)) AT TIME ZONE 'America/Chicago'
           BETWEEN now() AND now() + interval '24 hours'
     LIMIT 100
  LOOP
    BEGIN
      SELECT r.due, CASE WHEN r.has_due AND r.due > now() THEN to_char(r.due AT TIME ZONE 'America/Chicago', 'FMDy FMHH12:MI AM') END
        INTO v_due, v_by
        FROM public.job_confirm_rule(rec.id) r;
      SELECT max(n.created_at) INTO v_start
        FROM public.notifications n
       WHERE n.user_id = rec.helper_id AND n.job_id = rec.id
         AND n.title IN ('Still on for tomorrow?', 'Still on for today?', 'Confirm you''ll be there', 'Please confirm');
      IF (v_by IS NULL AND (v_start IS NULL OR v_start <= now() - interval '30 minutes'))
         OR (v_by IS NOT NULL
             AND public.confirm_ask_is_due(now(), v_start, GREATEST(rec.starts_at - interval '24 hours', rec.accepted_at, rec.helper_confirmed_at), v_due)) THEN
        INSERT INTO public.notifications (user_id, title, message, type, link, job_id)
        VALUES (rec.helper_id, 'Confirm you''ll be there',
                CASE WHEN v_by IS NULL
                     THEN 'Open "' || COALESCE(rec.title, 'the job') || '" and tap Confirm so the person who posted it knows you''re coming.'
                     ELSE 'Open "' || COALESCE(rec.title, 'the job') || '" and tap Confirm by ' || v_by || ' so the person who posted it knows you''re coming.' END,
                'job_update', '/jobs?job=' || rec.id::text, rec.id);
        total_pushed := total_pushed + 1;
      END IF;
    EXCEPTION WHEN OTHERS THEN
      PERFORM public.log_cron_defect(
        'sweep_dayof_confirm_reminders', format('p3:%s', rec.id), SQLERRM,
        jsonb_build_object('pass', 3, 'job_id', rec.id));
      RAISE NOTICE 'sweep_dayof_confirm_reminders p3: job % failed: %', rec.id, SQLERRM;
    END;
  END LOOP;

  RETURN total_pushed;
EXCEPTION WHEN OTHERS THEN
  PERFORM public.log_cron_defect(
    'sweep_dayof_confirm_reminders', 'run', SQLERRM,
    jsonb_build_object('phase', 'scan', 'pushed_before_failure', total_pushed));
  RETURN total_pushed;
END;
$function$;
REVOKE ALL ON FUNCTION public.sweep_dayof_confirm_reminders() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.sweep_dayof_confirm_reminders() TO service_role;

-- ── 3. AN AGREED COME-BACK IS REMINDED ──────────────────────────────────────
-- JWO-07: the job stays under way and its date moves, so every "before the start" sweep (which reads booked jobs) passes
-- it by. The same reminders as another agreed day (sweep_job_continue_day_reminders, which calls this): 2 hours before
-- to both, and that evening when it is not marked done. With no start time: 8 AM that day. The notice itself is the
-- record that it went out, so a reminder is sent once.
CREATE OR REPLACE FUNCTION public.sweep_come_back_reminders(p_now timestamptz DEFAULT NULL)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_now timestamptz := COALESCE(p_now, now());
  rec record;
  v_rows integer;
  v_sent integer := 0;
BEGIN
  FOR rec IN
    WITH coming AS (
      SELECT j.id AS job_id, j.title, j.customer_id, j.helper_id, c.new_date, c.new_start_time, c.decided_at,
             ((c.new_date + COALESCE(c.new_start_time, time '10:00')) AT TIME ZONE 'America/Chicago') AS starts_at,
             GREATEST(((c.new_date + time '19:00') AT TIME ZONE 'America/Chicago'),
                      ((c.new_date + COALESCE(c.new_start_time, time '10:00')) AT TIME ZONE 'America/Chicago') + interval '2 hours') AS evening_at
        FROM public.job_schedule_change_requests c
        JOIN public.refund_requests r ON r.schedule_change_id = c.id
        JOIN public.jobs j ON j.id = c.job_id
       WHERE c.status = 'accepted'
         AND j.status::text = 'in_progress'
         AND j.is_group_job IS NOT TRUE
         AND j.helper_id IS NOT NULL
         AND j.helper_completed_at IS NULL
         AND j.date_needed = c.new_date
         AND j.start_time IS NOT DISTINCT FROM c.new_start_time
    )
    SELECT q.*, k.kind
      FROM coming q
      CROSS JOIN LATERAL (VALUES
        (CASE WHEN v_now >= q.starts_at - interval '2 hours' AND v_now < q.starts_at - interval '90 minutes' THEN 'soon_helpr' END),
        (CASE WHEN v_now >= q.starts_at - interval '2 hours' AND v_now < q.starts_at - interval '90 minutes' THEN 'soon_poster' END),
        (CASE WHEN v_now >= q.evening_at AND v_now < q.evening_at + interval '3 hours' THEN 'evening_helpr' END),
        (CASE WHEN v_now >= q.evening_at AND v_now < q.evening_at + interval '3 hours' THEN 'evening_poster' END)
      ) AS k(kind)
     WHERE k.kind IS NOT NULL
     ORDER BY q.starts_at
     LIMIT 300
  LOOP
    -- The job is read again under a lock: one marked done, cancelled or moved since the list was built is not reminded.
    PERFORM 1 FROM public.jobs j
      WHERE j.id = rec.job_id AND j.status::text = 'in_progress' AND j.helper_id = rec.helper_id
        AND j.helper_completed_at IS NULL AND j.date_needed = rec.new_date
      FOR SHARE;
    CONTINUE WHEN NOT FOUND;
    INSERT INTO public.notifications (user_id, job_id, title, message, type, link)
    SELECT w.user_id, rec.job_id, w.title, w.message, 'job_updates', w.link || rec.job_id::text
      FROM (SELECT
              CASE WHEN rec.kind IN ('soon_helpr', 'evening_helpr') THEN rec.helper_id ELSE rec.customer_id END AS user_id,
              CASE rec.kind
                WHEN 'soon_helpr' THEN CASE WHEN rec.new_start_time IS NULL THEN 'Back on your job today' ELSE 'Back on your job in 2 hours' END
                WHEN 'soon_poster' THEN CASE WHEN rec.new_start_time IS NULL THEN 'Your Helpr is back today' ELSE 'Your Helpr is back in 2 hours' END
                WHEN 'evening_helpr' THEN 'Did you finish today?'
                ELSE 'Not marked done yet' END AS title,
              CASE rec.kind
                WHEN 'soon_helpr' THEN format(CASE WHEN rec.new_start_time IS NULL THEN '"%s" continues today, any time.' ELSE '"%s" continues today at %s.' END,
                                              COALESCE(rec.title, 'Your job'), to_char(rec.new_start_time, 'FMHH12:MI AM'))
                WHEN 'soon_poster' THEN format(CASE WHEN rec.new_start_time IS NULL THEN 'Your Helpr comes back to finish "%s" today, any time.' ELSE 'Your Helpr comes back to finish "%s" today at %s.' END,
                                               COALESCE(rec.title, 'your job'), to_char(rec.new_start_time, 'FMHH12:MI AM'))
                WHEN 'evening_helpr' THEN format('If "%s" is finished, open the job and tap Mark it done.', COALESCE(rec.title, 'your job'))
                ELSE format('Your Helpr hasn''t marked "%s" done today. Message them from the job. Your payment stays held.', COALESCE(rec.title, 'your job')) END AS message,
              CASE WHEN rec.kind IN ('soon_helpr', 'evening_helpr') THEN '/jobs?job=' ELSE '/posts?job=' END AS link) w
     WHERE w.user_id IS NOT NULL
       AND NOT EXISTS (SELECT 1 FROM public.notifications n
                        WHERE n.user_id = w.user_id AND n.job_id = rec.job_id AND n.title = w.title
                          AND n.created_at >= rec.decided_at);
    GET DIAGNOSTICS v_rows = ROW_COUNT;
    v_sent := v_sent + v_rows;
  END LOOP;
  RETURN v_sent;
END;
$function$;
REVOKE ALL ON FUNCTION public.sweep_come_back_reminders(timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.sweep_come_back_reminders(timestamptz) TO service_role;

-- ── 4. THE REST, CHANGED IN PLACE ───────────────────────────────────────────
DO $migrate$
DECLARE
  r        record;
  v_oid    oid;
  v_def    text;
  v_new    text;
  v_any    boolean;
  v_done   boolean;
BEGIN
  FOR r IN
    SELECT * FROM (VALUES
      (10, 'sweep_job_continue_day_reminders',
           $p$    v_sent := v_sent \+ 1;
  END LOOP;
  RETURN v_sent;$p$,
           $q$    v_sent := v_sent + 1;
  END LOOP;
  -- ADDED 20261228101502 (JWO-07): an agreed come-back is reminded on the same clock.
  v_sent := v_sent + public.sweep_come_back_reminders(v_now);
  RETURN v_sent;$q$, ''),

      -- JWO-02, JWO-03: the Nudge names the shared deadline.
      (20, 'nudge_confirm',
           $p$  v_by := to_char\(\(\(v_job\.date_needed \+ COALESCE\(v_job\.start_time, '00:00'::time\)\) - interval '2 hours'\), 'FMDy FMHH12:MI AM'\);$p$,
           $q$  -- CHANGED 20261228101502 (JWO-03): job_confirm_rule's deadline, NULL when there is none or it has passed.
  SELECT CASE WHEN r.has_due AND r.due > now() THEN to_char(r.due AT TIME ZONE 'America/Chicago', 'FMDy FMHH12:MI AM') END
    INTO v_by FROM public.job_confirm_rule(v_job.id) r;$q$, ''),
      (21, 'nudge_confirm',
           $p$  v_reposts := v_job\.parent_job_id IS NULL AND v_job\.is_group_job IS NOT TRUE;$p$,
           $q$  v_reposts := COALESCE((SELECT r.reposts FROM public.job_confirm_rule(v_job.id) r), false);$q$, ''),
      (22, 'nudge_confirm',
           $p$'"\. Please confirm 2 hours before the start\.'$p$,
           $q$'". Tap Confirm so they know you''re coming.'$q$, ''),
      (23, 'nudge_confirm',
           $p$      WHEN v_target = v_job\.helper_id
      THEN COALESCE\(v_sender, 'They'\) \|\| ' asked you to confirm you''ll be at "' \|\| COALESCE\(v_job\.title, 'the job'\)
           \|\| '"\. If you don''t confirm 2 hours before the start, it''s reposted to other Helprs\.'$p$,
           $q$      WHEN v_target = v_job.helper_id
      THEN COALESCE(v_sender, 'They') || ' asked you to confirm you''ll be at "' || COALESCE(v_job.title, 'the job')
           || '". Tap Confirm now, or the job is reposted to other Helprs.'$q$, ''),

      -- JWO-25: start reminders go to people who said yes, and to a crew member until THEY set out.
      (30, 'sweep_helpr_start_reminders',
           $p$         AND j\.helper_id IS NOT NULL
         AND j\.date_needed IS NOT NULL
         AND j\.start_time IS NOT NULL
      UNION ALL$p$,
           $q$         AND j.helper_id IS NOT NULL
         -- ADDED 20261228101502 (JWO-25): an offer is not a job yet; it has its own answer reminders.
         AND j.helper_confirmed_at IS NOT NULL
         AND j.date_needed IS NOT NULL
         AND j.start_time IS NOT NULL
      UNION ALL$q$, ''),
      (31, 'sweep_helpr_start_reminders',
           $p$        JOIN public\.group_job_helpers g ON g\.job_id = j\.id AND g\.helper_id IS NOT NULL
       WHERE j\.is_group_job IS TRUE
         AND j\.status IN \('open', 'accepted'\)$p$,
           $q$        JOIN public.group_job_helpers g ON g.job_id = j.id AND g.helper_id IS NOT NULL
       WHERE j.is_group_job IS TRUE
         -- CHANGED 20261228101502 (JWO-25): the first member to set out moves the crew to in_progress; the others are
         -- still at home. Only members who said yes and are not done.
         AND g.helper_confirmed_at IS NOT NULL
         AND g.helper_completed_at IS NULL
         AND j.status IN ('open', 'accepted', 'in_progress')$q$, ''),
      (32, 'sweep_helpr_start_reminders',
           $p$             \(j\.helper_confirmed_at IS NOT NULL AND j\.helper_dayof_confirmed_at IS NULL
              AND j\.is_group_job IS NOT TRUE AND j\.parent_job_id IS NULL
              AND NOT public\.job_posted_by_seed\(j\.customer_id\)\) AS owes_dayof$p$,
           $q$             -- CHANGED 20261228101502 (JWO-03): only a job that WILL be reposted (job_confirm_rule).
             (j.helper_dayof_confirmed_at IS NULL
              AND NOT public.job_posted_by_seed(j.customer_id)
              AND COALESCE((SELECT c.reposts FROM public.job_confirm_rule(j.id) c), false)) AS owes_dayof$q$, ''),
      (33, 'sweep_helpr_start_reminders',
           $p$rec\.owes_dayof AND rec\.starts_at - interval '2 hours' > v_now \+ interval '10 minutes'$p$,
           $q$rec.owes_dayof AND (SELECT c.due FROM public.job_confirm_rule(rec.job_id) c) > v_now + interval '10 minutes'$q$, ''),
      (34, 'sweep_helpr_start_reminders',
           $p$                      to_char\(rec\.date_needed \+ rec\.start_time - interval '2 hours', 'FMHH12:MI AM'\)\)$p$,
           $q$                      (SELECT to_char(c.due AT TIME ZONE 'America/Chicago', 'FMHH12:MI AM') FROM public.job_confirm_rule(rec.job_id) c))$q$, ''),
      (35, 'sweep_job_start_reminders',
           $p$      AND j\.is_group_job IS TRUE
      AND j\.status IN \('open', 'accepted'\)$p$,
           $q$      AND j.is_group_job IS TRUE
      -- CHANGED 20261228101502 (JWO-25): in_progress too; one member setting out must not stop everyone's reminder.
      AND j.status IN ('open', 'accepted', 'in_progress')$q$, ''),
      (36, 'sweep_job_start_reminders',
           $p$        SELECT g\.helper_id FROM public\.group_job_helpers g WHERE g\.job_id = rec\.id AND g\.helper_id IS NOT NULL
      LOOP$p$,
           $q$        -- CHANGED 20261228101502 (JWO-25): members who said yes and have not left yet, as the one-Helpr row above.
        SELECT g.helper_id FROM public.group_job_helpers g
         WHERE g.job_id = rec.id AND g.helper_id IS NOT NULL
           AND g.helper_confirmed_at IS NOT NULL
           AND g.helper_on_the_way_at IS NULL AND g.helper_arrived_at IS NULL AND g.helper_completed_at IS NULL
      LOOP$q$, ''),

      -- JWO-07: what happens next on an agreed come-back.
      (50, 'respond_job_schedule_change',
           $p$                     CASE WHEN now\(\) < \(\(v_req\.new_date - 1\)::timestamp AT TIME ZONE 'America/Chicago'\)$p$,
           $q$                     -- CHANGED 20261228101502 (JWO-07): a come-back on a job under way has no confirm step.
                     CASE WHEN v_refund_id IS NOT NULL AND v_job.status::text = 'in_progress'
                          THEN ' Next: come back then, finish, and tap Mark it done.'
                          WHEN now() < ((v_req.new_date - 1)::timestamp AT TIME ZONE 'America/Chicago')$q$, ''),

      -- JWO-19: the place offer_series_dates already names (FTU-0341).
      (60, 'series_holds_on_hire',
           $p$Pick the visit dates you want from My Jobs\.$p$,
           $q$Pick the visit dates you want on the job''s card in Working.$q$, ''),

      -- JWO-22: a no-show is reported after the visit's start, so nobody can take that date (claim_series_dates).
      (61, 'series_release_dates',
           $p$        CASE WHEN cardinality\(v_released\) = 1 THEN 'A visit date is open again' ELSE 'Visit dates are open again' END,$p$,
           $q$        -- CHANGED 20261228101502 (JWO-22): a missed visit has started, so it is not open to anyone.
        CASE WHEN p_reason = 'no_show' THEN 'Your visit was missed'
             WHEN cardinality(v_released) = 1 THEN 'A visit date is open again' ELSE 'Visit dates are open again' END,$q$, ''),
      (62, 'series_release_dates',
           $p$THEN '%6\$s didn''t show up for %1\$s on "%2\$s"%3\$s\. Another Helpr on the series can pick %4\$s up, or you can offer %5\$s to someone new\. A date nobody takes isn''t charged, or most of it comes back to your card if you already paid for it\.'$p$,
           $q$THEN '%6$s didn''t show up for %1$s on "%2$s"%3$s. That visit closes when the day is over, and you get a full refund for it. Your other visits stay as they are.'$q$, ''),
      (63, 'series_release_dates',
           $p$     WHERE h\.parent_job_id = p_parent
       AND h\.helper_id <> p_helper$p$,
           $q$     WHERE h.parent_job_id = p_parent
       AND p_reason IS DISTINCT FROM 'no_show' -- ADDED 20261228101502 (JWO-22)
       AND h.helper_id <> p_helper$q$, ''),

      -- JWO-24: an arrival nobody has proved is asked as a question, once, with the distance when there is one.
      (70, 'notify_poster_on_status_change',
           $p$      v_msg := v_helper_name \|\| ' checked in for "' \|\| NEW\.title \|\| '"\. Tap Confirm they''ve arrived on the job so they can start\.';$p$,
           $q$      -- CHANGED 20261228101502 (JWO-24): it said "has arrived" for a check-in from any distance.
      v_title := left(v_title, length(v_title) - length(v_helper_name || ' has arrived')) || 'Is ' || v_helper_name || ' at the door?';
      v_msg := v_helper_name || ' checked in for "' || NEW.title || '"'
        || CASE WHEN NEW.helper_arrival_near_miss_at IS DISTINCT FROM OLD.helper_arrival_near_miss_at AND NEW.helper_arrival_near_miss_ft IS NOT NULL
                THEN ', ' || NEW.helper_arrival_near_miss_ft::text || ' ft from the map pin' ELSE '' END
        || '. If they''re there, tap Confirm they''ve arrived so they can start.';$q$, ''),
      (71, 'mark_helper_arrival',
           $p$  IF v_near_miss AND v_new_window AND v_job\.customer_id IS NOT NULL THEN$p$,
           $q$  -- CHANGED 20261228101502 (JWO-24): the first check-in's notice (the trigger's) already carries the distance.
  IF v_near_miss AND v_new_window AND v_job.customer_id IS NOT NULL AND v_job.helper_arrived_at IS NOT NULL THEN$q$, ''),

      -- JWO-32, JWO-33: under the switches their one-Helpr twins use.
      (80, 'jobs_notice_email_type',
           $p$    -- Continue-day check-ins \(continue_day_check_in: the Helpr's first name leads the title\)\.$p$,
           $q$    -- CHANGED 20261228101502 (JWO-32): the fix clock starts here; the reminders after it were already emailed.
    WHEN p_type = 'work_status' AND p_title LIKE '% asked for a fix' THEN 'job_updates'
    -- CHANGED 20261228101502 (JWO-33): a crew's steps, as the same steps on a job with one Helpr.
    WHEN p_type = 'work_status' AND (p_title = 'Your crew finished' OR p_title LIKE '% finished their part'
                                     OR p_title LIKE '%''s part was approved') THEN 'work_status'
    WHEN p_type = 'job_updates' AND (p_title LIKE '% has arrived' OR p_title LIKE 'Is % at the door?') THEN 'transit_updates'
    WHEN p_type = 'job_updates' AND p_title LIKE '% confirmed their spot' THEN 'job_updates'
    WHEN p_type IN ('warning', 'job_updates') AND p_title IN ('A Helpr left your crew', 'Your crew is starting',
      'Your crew job is going ahead') THEN 'job_updates'
    WHEN p_type = 'job_update' AND p_title = 'Your crew comes today' THEN 'job_updates'
    WHEN p_type IN ('warning', 'job_updates') AND p_title = 'No-show warning' THEN 'job_updates'
    WHEN p_type = 'financial_alerts' AND p_title IN ('Your work was confirmed', 'Your work was approved') THEN p_type
    -- CHANGED 20261228101502 (JWO-07): the other agreed day's reminders.
    WHEN p_type = 'job_updates' AND p_title IN ('Back on your job in 2 hours', 'Your Helpr is back in 2 hours',
      'Back on your job today', 'Your Helpr is back today') THEN 'job_updates'
    -- Continue-day check-ins (continue_day_check_in: the Helpr's first name leads the title).$q$, '')
    ) AS t(ord, fn, pat, rep, flags)
    ORDER BY ord
  LOOP
    v_any := false;
    v_done := false;
    FOR v_oid IN
      SELECT p.oid
        FROM pg_proc p
        JOIN pg_namespace n ON n.oid = p.pronamespace
       WHERE n.nspname = 'public'
         AND p.proname = r.fn
         AND p.prokind = 'f'
    LOOP
      v_any := true;
      v_def := pg_get_functiondef(v_oid);
      -- Already in (a replay): the new text is there, so nothing is written twice.
      IF position(r.rep in v_def) > 0 THEN
        v_done := true;
        CONTINUE;
      END IF;
      v_new := regexp_replace(v_def, r.pat, r.rep, r.flags);
      IF v_new IS DISTINCT FROM v_def THEN
        EXECUTE v_new;
        v_done := true;
      END IF;
    END LOOP;

    IF NOT v_any THEN
      RAISE WARNING 'job day notices %: public.% does not exist, skipped', r.ord, r.fn;
    ELSIF NOT v_done THEN
      -- Fail closed: a pattern that no longer matches means the function moved, and a silent skip would ship half.
      RAISE EXCEPTION 'job day notices %: the text to change is not in public.%', r.ord, r.fn;
    END IF;
  END LOOP;
END
$migrate$;
