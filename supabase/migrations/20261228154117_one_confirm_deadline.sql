-- JWO-03, second half (review of 8858d68e05): the confirm deadline was still worked out in four places, and they
-- disagreed when an offer was accepted late, the time was moved, or the app had been down.
--
-- WHAT WAS WRONG. An offer sent 200 minutes ago and accepted 5 minutes ago, for a job in 140 minutes: the repost sweep
-- spared that Helpr, while "Pat confirmed the job" and "You're booked" told them a time to confirm by, "or the job is
-- reposted". The same after a moved time. And job_confirm_rule did not know the extra hour a deadline gets after an
-- outage (20261228121440), so the notices named the old one.
--
-- NOW job_confirm_rule is the only place it is worked out, and everyone asks it:
--   settled   the last of: the offer, the yes, an accepted move of the time
--   due       2 hours before the start, or an hour after `settled` when that is later, never past the start; one that
--             ended while the app was down, or in the hour after, is an hour after it came back
--   has_due   there is such a time before the start: not when it was settled in the last 2.5 hours
--   reposts   missing it reposts the job: never a crew, never a visit of a repeating job
-- sweep_confirm_reminders_and_repost asks it too, so what the notices promise is what the sweep does. The one change in
-- what the sweep does: the hour is counted from the yes, not from the offer, so a Helpr who said yes 2.5 to 3 hours
-- before the start keeps up to 30 minutes more. No fee, strike or payment time changes.
--
-- my_confirm_deadlines() gives the app the same answer for the caller's own jobs, so a card can't promise a repost the
-- server won't make.
--
-- REPLAY-SAFE: CREATE OR REPLACE, and rewrites that find their own text on a replay. AUTHZ: the rule stays service
-- role only; my_confirm_deadlines reads the caller's own booked jobs and nothing else.
-- Proof: src/test/pglite/oneConfirmDeadline.pglite.mjs. Guard: src/test/confirmDeadlineOneRule.test.ts.

-- ── 1. THE RULE ─────────────────────────────────────────────────────────────
-- p_hired_at: "as if they said yes then", for the notice that goes out in the middle of a hire.
CREATE OR REPLACE FUNCTION public.job_confirm_rule_at(p_job_id uuid, p_hired_at timestamptz)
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
      SELECT s.is_group_job, s.parent_job_id, s.starts_at,
             COALESCE(s.settled_at > s.starts_at - interval '2 hours 30 minutes', false) AS late,
             CASE WHEN s.due > o.down_from AND s.due < o.back_at + interval '1 hour'
                  THEN LEAST(s.starts_at, o.back_at + interval '1 hour') ELSE s.due END AS due
        FROM (SELECT q.*, LEAST(q.starts_at, GREATEST(q.starts_at - interval '2 hours', q.settled_at + interval '1 hour')) AS due
                FROM (SELECT j.is_group_job, j.parent_job_id,
                             GREATEST(j.accepted_at, j.helper_confirmed_at, p_hired_at,
                                      (SELECT max(c.decided_at) FROM public.job_schedule_change_requests c
                                        WHERE c.job_id = j.id AND c.status = 'accepted')) AS settled_at,
                             (j.date_needed + COALESCE(j.start_time, '00:00'::time)) AT TIME ZONE 'America/Chicago' AS starts_at
                        FROM public.jobs j
                       WHERE j.id = p_job_id AND j.date_needed IS NOT NULL) q) s
        LEFT JOIN public.recent_outage() o ON true
    ) d;
$fn$;
REVOKE ALL ON FUNCTION public.job_confirm_rule_at(uuid, timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.job_confirm_rule_at(uuid, timestamptz) TO service_role;

CREATE OR REPLACE FUNCTION public.job_confirm_rule(p_job_id uuid)
RETURNS TABLE(due timestamptz, has_due boolean, reposts boolean)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
  SELECT r.due, r.has_due, r.reposts FROM public.job_confirm_rule_at(p_job_id, NULL) r;
$fn$;
REVOKE ALL ON FUNCTION public.job_confirm_rule(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.job_confirm_rule(uuid) TO service_role;

-- ── 2. THE SAME ANSWER FOR THE APP ──────────────────────────────────────────
-- The caller's booked jobs that start in the next 3 days and still wait on the Helpr's confirm. due_at is the start
-- when there is no deadline, which is how the app reads "nothing is reposted" (confirmReposts).
CREATE OR REPLACE FUNCTION public.my_confirm_deadlines()
RETURNS TABLE(job_id uuid, due_at timestamptz)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
  SELECT j.id,
         CASE WHEN r.has_due THEN r.due
              ELSE (j.date_needed + COALESCE(j.start_time, '00:00'::time)) AT TIME ZONE 'America/Chicago' END
    FROM public.jobs j
   CROSS JOIN LATERAL public.job_confirm_rule(j.id) r
   WHERE auth.uid() IN (j.customer_id, j.helper_id)
     AND j.status::text = 'accepted'
     AND j.is_group_job IS NOT TRUE
     AND j.helper_id IS NOT NULL
     AND j.helper_confirmed_at IS NOT NULL
     AND j.helper_dayof_confirmed_at IS NULL
     AND j.date_needed BETWEEN (now() AT TIME ZONE 'America/Chicago')::date - 1
                           AND (now() AT TIME ZONE 'America/Chicago')::date + 3
   LIMIT 200;
$fn$;
REVOKE ALL ON FUNCTION public.my_confirm_deadlines() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.my_confirm_deadlines() TO authenticated, service_role;

-- ── 3. THE REPOST SWEEP ASKS IT ─────────────────────────────────────────────
-- Restated from 20261228121440. The arithmetic (v_due, v_late, the outage) is gone; the three branches are the same.
CREATE OR REPLACE FUNCTION public.sweep_confirm_reminders_and_repost()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $fn$
DECLARE
  r record;
  v_rule record;
  v_reminded integer := 0;
  v_reposted integer := 0;
  v_by text;
  v_notice record;
  v_text record;
BEGIN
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
      -- CHANGED 20261228154117: the deadline, the late hire and the outage hour are job_confirm_rule's (the same answer
      -- as confirmDeadlineMs in supabase/functions/_shared/confirmDeadline.ts), so the words and the repost agree.
      SELECT * INTO v_rule FROM public.job_confirm_rule(r.id);
      -- JOB-612: the deadline as a clock time ("Thu 7:00 AM"), the moment the repost happens.
      v_by := to_char(v_rule.due AT TIME ZONE 'America/Chicago', 'FMDy FMHH12:MI AM');
      IF v_rule.reposts AND now() >= v_rule.due THEN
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
      -- COMBINED (JOB-236, owner Q1 answer A): settled inside the last 2.5 hours, or an outage hour that runs into the
      -- start: never reposted, asked every 30 minutes, and no time or repost in the words.
      ELSIF NOT v_rule.reposts THEN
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
              v_rule.due) THEN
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
GRANT EXECUTE ON FUNCTION public.sweep_confirm_reminders_and_repost() TO service_role;

-- ── 4. THE TWO NOTICES THAT STILL COUNTED FOR THEMSELVES ────────────────────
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
      (10, 'confirm_job_still_on',
           $p$  v_due timestamptz;
  v_when text;$p$,
           $q$  v_due timestamptz;
  v_reposts boolean; -- ADDED 20261228154117
  v_when text;$q$, ''),
      (11, 'confirm_job_still_on',
           $p$      v_starts := \(v_job\.date_needed \+ COALESCE\(v_job\.start_time, '00:00'::time\)\) AT TIME ZONE 'America/Chicago';
      v_due := v_starts - interval '2 hours';
      IF v_job\.accepted_at IS NOT NULL THEN
        v_due := CASE WHEN v_job\.accepted_at > v_starts - interval '150 minutes' THEN v_starts
                      ELSE LEAST\(v_starts, GREATEST\(v_due, v_job\.accepted_at \+ interval '1 hour'\)\) END;
      END IF;
      v_when := public\.job14_notice_when\(v_due\);$p$,
           $q$      -- CHANGED 20261228154117: job_confirm_rule's answer; no time when there is none, or it has passed.
      SELECT rule.reposts, CASE WHEN rule.has_due AND rule.due > now() THEN public.job14_notice_when(rule.due) END
        INTO v_reposts, v_when FROM public.job_confirm_rule(p_job_id) rule;$q$, ''),
      (12, 'confirm_job_still_on',
           $p$        \|\| CASE WHEN v_when IS NOT NULL AND v_due < v_starts AND v_job\.parent_job_id IS NULL
                     AND v_job\.is_group_job IS NOT TRUE
$p$,
           $q$        || CASE WHEN v_when IS NOT NULL AND v_reposts
$q$, ''),
      -- The hire is happening now, whenever the offer went out.
      (20, 'notify_on_payment_escrowed',
           $p$          v_confirm_by := \(\(NEW\.date_needed \+ COALESCE\(NEW\.start_time, '00:00'::time\)\) AT TIME ZONE 'America/Chicago'\)
                          - interval '2 hours';$p$,
           $q$          -- CHANGED 20261228154117: job_confirm_rule_at's answer, NULL when there is no time to name.
          SELECT CASE WHEN rule.has_due THEN rule.due END INTO v_confirm_by FROM public.job_confirm_rule_at(NEW.id, now()) rule;$q$, '')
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
      RAISE WARNING 'one confirm deadline %: public.% does not exist, skipped', r.ord, r.fn;
    ELSIF NOT v_done THEN
      -- Fail closed: a pattern that no longer matches means the function moved, and a silent skip would ship half.
      RAISE EXCEPTION 'one confirm deadline %: the text to change is not in public.%', r.ord, r.fn;
    END IF;
  END LOOP;
END
$migrate$;
