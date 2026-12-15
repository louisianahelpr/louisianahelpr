-- JOB-236 (audit 12-03, owner Q1 answer A): same-day hires are no longer undone minutes after they accept.
--
-- sweep_confirm_reminders_and_repost (every 5 minutes) reposted ANY solo accepted job with no day-of confirm once it
-- was 2 hours from the start, and never looked at when the Helpr was hired. Offers can be sent until 15 minutes
-- before the start and an accept never counts as the confirm (Q1570), so a Helpr hired at T-1h20m was removed at
-- the next tick, told "Don't go", and the job reopened: the next hire was removed the same way, a loop no hire
-- could escape. An accepted move to a time inside the window did the same.
--
-- Owner A: never auto-remove a Helpr who was hired (helper_confirmed_at, the accept stamp), or whose time was moved
-- (an accepted job_schedule_change_requests row decided), within the last 2.5 hours before the start. Ask them to
-- confirm every 30 minutes instead (no repost threat in those words). Everyone else keeps today's rule and words.
--
-- Restates the newest body (20261205180016_confirm_repost_keeps_no_strike_line) with only that change.
-- REPLAY-SAFETY: CREATE OR REPLACE only; job_schedule_change_requests exists since 20260927012807.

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
  v_late boolean;
BEGIN
  FOR r IN
    SELECT j.id, j.title, j.customer_id, j.helper_id, j.dayof_confirm_reminder_sent_at, j.helper_confirmed_at,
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
      -- JOB-236 (owner Q1 answer A): a Helpr hired, or whose time was moved, inside the last 2.5 hours before the start
      -- never had a fair chance to confirm. They are never reposted; they are asked every 30 minutes instead.
      v_late := r.helper_confirmed_at > r.starts_at - interval '2 hours 30 minutes'
        OR EXISTS (SELECT 1 FROM public.job_schedule_change_requests c
                    WHERE c.job_id = r.id AND c.status = 'accepted'
                      AND c.decided_at > r.starts_at - interval '2 hours 30 minutes');
      IF r.starts_at <= now() + interval '2 hours' AND NOT v_late THEN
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
                          AND n.title IN ('Still on for tomorrow?', 'Confirm you''ll be there', 'Please confirm')
                          AND n.created_at > now() - interval '30 minutes') THEN
          INSERT INTO public.notifications (user_id, title, message, type, link, job_id)
          VALUES (r.helper_id, 'Confirm you''ll be there',
                  'Open "' || COALESCE(r.title, 'the job') || '" and tap Confirm so the person who posted it knows you''re coming.',
                  'job_update', '/jobs?job=' || r.id::text, r.id);
          v_reminded := v_reminded + 1;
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
