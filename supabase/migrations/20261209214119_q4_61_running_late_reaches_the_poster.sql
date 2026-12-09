-- Fix queue 12-03 Q4-61, JOB-610: "Running late" could reach nobody while the Helpr was told "<First> knows".
--
-- RunningLateSheet inserted a plain chat row, so the poster heard only through notify_message_recipient: nothing if
-- they had muted the chat or a message alert for it was written in the last 15 minutes (the Helpr's own "Leaving
-- now"), a text held until 8 AM at night or dropped as coalesced, and an email without the words. Now:
--   1. helper_running_late(p_job_id, p_minutes): the hired Helpr (or a crew Helpr) on an accepted or in-progress job
--      sends the same chat row AND a notice to the poster: title 'Running late', message '<Helpr> is running about
--      <n> min late on "<job>". They expect to arrive around <time>.' (type job_updates, the job's link).
--   2. job_reminder_types 'running_late' (always on): the push ignores the poster's category switch, as for every
--      always-on job reminder (fan_out_push_on_notification). Settings lists it under Job reminders as Always on.
--   3. sms_kind_for: texted as 'starting_soon' (urgent). jobs_notice_email_type: emailed under job_updates.
--
-- sms_kind_for restated from 20261209171447 and jobs_notice_email_type from 20261207154035 (their newest), verbatim
-- except the lines marked CHANGED 20261209214119. MONEY: none. AUTHZ: the new RPC checks the caller is the hired or
-- crew Helpr; EXECUTE for authenticated only. REPLAY-SAFE: CREATE OR REPLACE, ON CONFLICT DO NOTHING.
-- Proof: src/test/pglite/q461RunningLate.pglite.mjs.

CREATE OR REPLACE FUNCTION public.helper_running_late(p_job_id uuid, p_minutes integer)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $fn$
DECLARE
  v_uid uuid := auth.uid();
  v_job public.jobs;
  v_name text;
  v_at text;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;
  IF p_job_id IS NULL OR p_minutes IS NULL OR p_minutes < 1 OR p_minutes > 180 THEN
    RAISE EXCEPTION 'invalid_minutes' USING ERRCODE = '22023';
  END IF;
  -- Locked, so the status read below is the one a concurrent cancel or completion is not changing.
  SELECT * INTO v_job FROM public.jobs WHERE id = p_job_id FOR UPDATE;
  IF v_job.id IS NULL
     OR NOT (v_job.helper_id = v_uid
             OR EXISTS (SELECT 1 FROM public.group_job_helpers g WHERE g.job_id = p_job_id AND g.helper_id = v_uid)) THEN
    RAISE EXCEPTION 'not_your_job' USING ERRCODE = '42501';
  END IF;
  IF v_job.status::text NOT IN ('accepted', 'in_progress') THEN
    RAISE EXCEPTION 'job_not_active' USING ERRCODE = '22023';
  END IF;
  -- A job can outlive its poster: nobody to tell.
  IF v_job.customer_id IS NULL THEN
    RAISE EXCEPTION 'no_poster' USING ERRCODE = '22023';
  END IF;

  -- The same chat row the sheet sent (runningLateMessage in RunningLateSheet.tsx), so the chat shows it.
  INSERT INTO public.messages (job_id, sender_id, receiver_id, content, read, is_system)
  VALUES (p_job_id, v_uid, v_job.customer_id,
          'Running about ' || p_minutes || ' minutes late. Sorry for the wait.', false, false);

  SELECT public.member_display_name(full_name, 'Your Helpr') INTO v_name FROM public.profiles WHERE user_id = v_uid;
  v_at := to_char((now() + make_interval(mins => p_minutes)) AT TIME ZONE 'America/Chicago', 'FMHH12:MI AM');
  INSERT INTO public.notifications (user_id, title, message, type, link, job_id)
  VALUES (v_job.customer_id, 'Running late',
          COALESCE(v_name, 'Your Helpr') || ' is running about ' || p_minutes || ' min late on "'
            || COALESCE(NULLIF(btrim(v_job.title), ''), 'your job') || '". They expect to arrive around ' || v_at || '.',
          'job_updates', '/posts?job=' || p_job_id::text, p_job_id);
END;
$fn$;
REVOKE ALL ON FUNCTION public.helper_running_late(uuid, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.helper_running_late(uuid, integer) TO authenticated, service_role;

INSERT INTO public.job_reminder_types AS t (kind, label, description, always_on, pref_column, match_type, match_title, match_message_like, sort_order) VALUES
  ('running_late', 'Running late', 'When your Helpr says they''ll be late, with the new arrival time.', true, NULL, 'job_updates', 'Running late', NULL, 15)
ON CONFLICT (kind) DO NOTHING;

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
    -- CHANGED (DEC-242, fix queue 12-03 Q4-46): the return and no-show answer reminders sweep_needs_you_reminders sends.
    WHEN p_type = 'declutter_refunds' AND p_title IN ('Bring the item back', 'Send your return address', 'Pick up the return',
                                                      'Confirm the return', 'Return closes soon') THEN 'needs_you'
    WHEN p_type = 'declutter_pickups' AND p_title IN ('Answer the no-show report', 'No-show answer due soon') THEN 'needs_you'
    -- S016 (Shops audit 11-12): the shop's answer to a waiting order (sweep_needs_you_reminders). Ahead of the job offer
    -- row, which shares the 'new_offers' type.
    -- CHANGED (SHO-474): the sweep's '/shops/dashboard' link makes declutter_notice_type store the row as 'shops_orders',
    -- so that is the type this line sees; 'new_offers' stays for any row written under the old type.
    WHEN p_type IN ('new_offers', 'shops_orders') AND p_title IN ('Answer the new order', 'Order drops soon') THEN 'needs_you'
    -- A job offer has an answer deadline (direct offer, or the hire offer).
    WHEN p_type = 'new_offers' AND p_title IN ('You got a direct job offer!', 'New job offer', '📋 New job offer!') THEN 'job_offer'
    WHEN p_type = 'info' AND p_title = '📋 New job offer!' THEN 'job_offer'
    WHEN p_type = 'application' AND p_title = 'New application' THEN 'application'
    WHEN p_type = 'job_update' AND p_title = 'Starting soon' THEN 'starting_soon'
    -- Q2483: the 2-hour and head-out start reminders are as time-critical as Starting soon.
    WHEN p_type = 'job_update' AND p_title IN ('Your job starts in 2 hours', 'Time to head out') THEN 'starting_soon'
    -- CHANGED 20261209214119 (JOB-610): the Helpr's "Running late" is as time-critical as Starting soon (urgent: never
    -- held for the house quiet hours, never coalesced with message texts).
    WHEN p_type = 'job_updates' AND p_title = 'Running late' THEN 'starting_soon'
    WHEN p_type = 'job_updates' AND p_title = 'New date or time requested' THEN 'reschedule'
    WHEN p_type IN ('warning', 'job_updates') AND p_title IN ('A dispute was opened', 'Job disputed') THEN 'dispute'
    WHEN p_type IN ('payment', 'warning', 'job_updates') AND p_title IN ('Job cancelled', 'Job cancelled — you''ll be compensated') THEN 'job_cancelled'
    WHEN p_type IN ('warning', 'job_updates') AND p_title = 'Your Helpr cancelled' THEN 'job_cancelled'
    WHEN p_type = 'job_updates' AND p_title = 'Job auto-cancelled' THEN 'job_cancelled'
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

CREATE OR REPLACE FUNCTION public.jobs_notice_email_type(p_type text, p_title text)
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path TO 'public'
AS $fn$
  SELECT CASE
    -- Hired and paid (Payments / Financial alerts: the row's own type).
    -- CHANGED 20261207154035 (FTU-0567): the Helpr's hired notice is titled 'You''re booked' (was 'Job funded').
    WHEN p_type = 'financial_alerts' AND p_title IN ('You''re booked', 'Payout released', 'You received a tip!') THEN p_type
    WHEN p_type = 'financial_alerts' AND p_title LIKE '% tipped you %' THEN p_type
    WHEN p_type IN ('payment', 'info') AND p_title IN ('Job approved!', 'Job complete', 'Helpr support approved your job', 'Job completed!') THEN p_type
    -- The poster cancelled (poster_cancel_job: 'payment' when the Helpr is paid for their time, else 'job_updates').
    WHEN p_type IN ('payment', 'job_updates') AND p_title IN ('Job cancelled', 'Job cancelled — you''ll be compensated') THEN p_type
    -- A dispute opened (the parties' copies; 'A dispute was opened' is filed under job_updates before insert).
    WHEN p_type IN ('warning', 'job_updates') AND p_title IN ('A dispute was opened', 'Revision deadline passed: dispute opened') THEN 'job_updates'
    -- Reschedule asked, answered, withdrawn, not applied, unanswered.
    WHEN p_type IN ('warning', 'job_updates') AND p_title IN ('New date or time requested', 'New date or time accepted',
      'New date or time declined', 'New date or time not possible', 'Offer to come back not answered in time',
      'Date or time request withdrawn', 'New date or time not applied', 'Your new time wasn''t answered') THEN 'job_updates'
    -- The start passed with no check-in; the last chance to approve.
    WHEN p_type = 'work_status' AND p_title IN ('Start time passed', 'Job day ended', 'Please review the work') THEN 'work_status'
    -- Continue-day check-ins (continue_day_check_in: the Helpr's first name leads the title).
    WHEN p_type = 'job_updates' AND (p_title LIKE '% is on the way back' OR p_title LIKE '% is back at the job'
                                     OR p_title LIKE '% started working again') THEN 'job_updates'
    -- CHANGED 20261108214605 (owner #4): a missed continue day, told to the other side.
    WHEN p_type = 'job_updates' AND p_title IN ('Reported: didn''t come back', 'Your Helpr can''t come back') THEN 'job_updates'
    -- CHANGED 20261209214119 (JOB-610): the Helpr is running late, with the new arrival time in the words.
    WHEN p_type = 'job_updates' AND p_title = 'Running late' THEN 'job_updates'
    -- CHANGED 20261203183925 (JOB-371): review-nag-cron's two reminders, emailed under the Reviews switch.
    WHEN p_type = 'review' AND p_title IN ('How was your experience?', 'Last reminder — how was your experience?') THEN 'review'
    -- CHANGED 20261203220649 (JOB-169): a direct offer (notify_helper_on_direct_offer), under the Job offers switch.
    WHEN p_type = 'new_offers' AND p_title IN ('You got a direct job offer!') THEN 'new_offers'
    -- CHANGED 20261203220649 (JOB-237): the day-before confirm, the confirm reminder, the Nudge, the Helpr's
    -- "Job reposted ... Don't go" and the poster's T-12h alert, under Job updates. Matched on the type each row
    -- carries once the BEFORE INSERT triggers ran ('Your Helpr hasn''t confirmed yet' is refiled to job_updates).
    WHEN p_type IN ('job_update', 'job_updates', 'warning') AND p_title IN ('Still on for tomorrow?',
      'Confirm you''ll be there', 'Please confirm', 'Job reposted', 'Your Helpr hasn''t confirmed yet') THEN 'job_updates'
    -- CHANGED 20261203220649 (JOB-237): the start reminders (sweep_helpr_start_reminders, Starting soon), under Work
    -- status. A switchable reminder the member turned off is never written (trg_notifications_reminder_choice), so
    -- it is never emailed either.
    WHEN p_type = 'job_update' AND p_title IN ('Starting soon', 'Your job starts in 2 hours', 'You have a job today',
      'Time to head out') THEN 'work_status'
    ELSE NULL
  END;
$fn$;
REVOKE ALL ON FUNCTION public.jobs_notice_email_type(text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.jobs_notice_email_type(text, text) TO service_role;
