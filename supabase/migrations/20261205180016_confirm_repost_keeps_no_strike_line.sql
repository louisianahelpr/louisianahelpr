-- Fix queue 1203 Q4-08, after the rebase onto train/ftux-1203: two migrations restate
-- public.sweep_confirm_reminders_and_repost() and neither has the other's change.
--
--   20261203192005_confirm_reminders_say_the_deadline (Q4-08): the reminder and the repost notice name the deadline
--     as a clock time (JOB-612), the poster gets a bell + push row the moment the job is reposted (JOB-239), one bad
--     job is logged and skipped instead of stopping the whole sweep (JOB-244), and the 3-hourly ask follows "Still on
--     for tomorrow?" instead of doubling it (JOB-617).
--   20261203210000_q5_154_notice_wording (Q5-154, FTU-0553/FTU-1747): the repost notice says "This isn't a strike."
--     and the reminder no longer names the button in Title Case.
--
-- 20261203210000 is newer, so a replay ends on its body and loses all four Q4-08 fixes; db-deploy's --include-all
-- would apply 192005 last on prod and lose Q5-154's line. This file is newer than both and restates the union: the
-- Q4-08 body, with Q5-154's "This isn't a strike." in the repost notice. The 3-hourly reminder keeps Q5-154's
-- 'Open "X" and tap Confirm' and adds the deadline: every confirm button shows just "Confirm" (pairLabel.ts
-- buttonLabel, owner 11-01); "Confirm you'll be at the job" is only its accessible name, so a notice never quotes it.
--
-- It also restates public.nudge_confirm(uuid) from 20261203192005 (Q4-08 review):
--   JOB-614  the poster's next step is "tap Confirm", the word on the button (POSTER_CONFIRM_LABEL is only its
--            aria-label), not "tap Confirm it's still on".
--   v_by     a job with no date_needed has no deadline to name; the Helpr's nudge then says the rule in words
--            instead of the whole message going NULL and the INSERT failing.
--
-- REPLAY-SAFETY: CREATE OR REPLACE only; every object it calls exists by 20261203192005.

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
      -- JOB-617: "Still on for tomorrow?" (sweep_dayof_confirm_reminders) is the first ask; this one follows every
      -- 3 hours after it. The T-23h30m fallback keeps a Helpr that sweep skipped reminded.
      ELSIF (r.dayof_confirm_reminder_sent_at IS NOT NULL OR r.starts_at <= now() + interval '23 hours 30 minutes')
        AND NOT EXISTS (SELECT 1 FROM public.notifications n
                         WHERE n.user_id = r.helper_id AND n.job_id = r.id
                           AND n.title IN ('Still on for tomorrow?', 'Confirm you''ll be there', 'Please confirm')
                           AND n.created_at > now() - interval '3 hours') THEN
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
  -- NULL when the job has no date: the CASE below then says the rule in words.
  v_by := to_char(((v_job.date_needed + COALESCE(v_job.start_time, '00:00'::time)) - interval '2 hours'), 'FMDy FMHH12:MI AM');
  INSERT INTO public.notifications (user_id, title, message, type, link, job_id)
  VALUES (
    v_target, 'Please confirm',
    CASE
      WHEN v_target = v_job.helper_id AND v_by IS NOT NULL
      THEN COALESCE(v_sender, 'They') || ' asked you to confirm you''ll be at "' || COALESCE(v_job.title, 'the job') || '". Confirm by '
           || v_by || ', or the job is reposted to other Helprs.'
      WHEN v_target = v_job.helper_id
      THEN COALESCE(v_sender, 'They') || ' asked you to confirm you''ll be at "' || COALESCE(v_job.title, 'the job')
           || '". If you don''t confirm 2 hours before the start, it''s reposted to other Helprs.'
      -- JOB-614: every Jobs notice ends with the next step (owner 11-01), in the button's own word.
      ELSE COALESCE(v_sender, 'They') || ' asked you to confirm "' || COALESCE(v_job.title, 'the job') || '" is still on. Next: tap Confirm so '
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
