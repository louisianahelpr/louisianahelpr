-- JOB-462, JOB-172, JOB-296, JOB-272 (audit-final 2026-12-21): the Jobs side had no reminder before a clock ran out.
-- Declutter and Shops have had one since 11-07 (sweep_needs_you_reminders); an unanswered job offer, job refund
-- request, Helpr Guarantee request or asked-for fix just closed or went to our team. The same ladder now runs for
-- Jobs: one reminder as the deadline nears, one in the last 2 hours, never in quiet hours, on the same 10-minute cron.
-- Also: job refund requests and Helpr Guarantee steps are emailed, and the ones that start a clock are texted.

ALTER TABLE public.needs_you_reminder_sends DROP CONSTRAINT IF EXISTS needs_you_reminder_sends_step_check;
ALTER TABLE public.needs_you_reminder_sends ADD CONSTRAINT needs_you_reminder_sends_step_check
  CHECK (step IN ('offer', 'refund_answer', 'refund_offer', 'shop_order', 'no_show_answer', 'refund_return',
                  'job_offer', 'jobs_refund_answer', 'guarantee_helpr_answer', 'guarantee_poster_answer',
                  'guarantee_fix_day', 'job_fix_owed', 'job_fix_check', 'job_mark_done'));

CREATE OR REPLACE FUNCTION public.sweep_jobs_needs_you_reminders(p_now timestamptz DEFAULT now())
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  r record;
  v_sent integer := 0;
  v_rung smallint;
  v_by text;
  v_title text;
  v_body text;
  v_local timestamp := p_now AT TIME ZONE 'America/Chicago';
  v_night_end timestamptz := ((v_local::date + 1) + time '08:00') AT TIME ZONE 'America/Chicago';
  -- The last half hour before quiet hours: a deadline that lands overnight gets its last reminder now.
  v_last_call boolean := v_local::time >= time '20:20';
  v_grace interval := make_interval(hours => (public.guarantee_rules() ->> 'fix_grace_hours')::integer);
BEGIN
  IF public.needs_you_reminder_quiet(p_now) THEN
    RETURN 0;
  END IF;

  FOR r IN
    SELECT d.*,
           COALESCE(NULLIF(btrim(j.title), ''), 'your job') AS what,
           public.member_display_name(p.full_name, d.nobody) AS who
      FROM (
        -- JOB-462: a hire waiting on the Helpr's yes.
        SELECT 'job_offer'::text AS step, jb.id AS ref_id, jb.id AS job_id, jb.response_deadline AS deadline,
               jb.helper_id AS to_id, jb.customer_id AS other_id, 'The person who posted it' AS nobody,
               EXISTS (SELECT 1 FROM public.job_accept_pending a WHERE a.job_id = jb.id AND a.helper_id = jb.helper_id) AS yes_pending,
               NULL::date AS fix_date
          FROM public.jobs jb
         WHERE jb.status::text = 'accepted' AND jb.is_group_job IS NOT TRUE
           AND jb.helper_id IS NOT NULL AND jb.helper_confirmed_at IS NULL
           AND jb.response_deadline > p_now AND jb.response_deadline <= p_now + interval '12 hours'
        UNION ALL
        -- A direct offer.
        SELECT 'job_offer', jb.id, jb.id, jb.direct_offer_expires_at, jb.offered_to_helper_id, jb.customer_id, 'The person who posted it',
               EXISTS (SELECT 1 FROM public.job_accept_pending a WHERE a.job_id = jb.id AND a.helper_id = jb.offered_to_helper_id),
               NULL
          FROM public.jobs jb
         WHERE jb.status::text = 'open' AND jb.direct_offer_status = 'pending' AND jb.offered_to_helper_id IS NOT NULL
           AND public.job_payment_is_listed(jb.payment_status)
           AND jb.direct_offer_expires_at > p_now AND jb.direct_offer_expires_at <= p_now + interval '12 hours'
        UNION ALL
        -- A spot on a crew.
        SELECT 'job_offer', g.id, g.job_id, g.response_deadline, g.helper_id, jb.customer_id, 'The person who posted it',
               EXISTS (SELECT 1 FROM public.job_accept_pending a WHERE a.job_id = g.job_id AND a.helper_id = g.helper_id),
               NULL
          FROM public.group_job_helpers g
          JOIN public.jobs jb ON jb.id = g.job_id
         WHERE jb.is_group_job IS TRUE AND jb.status::text IN ('open', 'accepted', 'in_progress')
           AND g.helper_id IS NOT NULL AND g.helper_confirmed_at IS NULL
           AND g.response_deadline > p_now AND g.response_deadline <= p_now + interval '12 hours'
        UNION ALL
        -- JOB-172: a refund request the Helpr has not answered. No answer = our team decides.
        SELECT 'jobs_refund_answer', q.id, q.job_id, q.answer_by, q.responder_id, q.requester_id, 'The person who posted it', false, NULL
          FROM public.refund_requests q
         WHERE q.status = 'open' AND q.answer_by > p_now AND q.answer_by <= p_now + interval '24 hours'
        UNION ALL
        -- JOB-296: the three waits inside a Helpr Guarantee request.
        SELECT CASE c.status WHEN 'awaiting_helpr' THEN 'guarantee_helpr_answer' ELSE 'guarantee_poster_answer' END,
               c.id, c.job_id,
               CASE c.status WHEN 'awaiting_helpr' THEN c.helpr_answer_by ELSE c.poster_answer_by END,
               CASE c.status WHEN 'awaiting_helpr' THEN c.helper_id ELSE c.poster_id END,
               CASE c.status WHEN 'awaiting_helpr' THEN c.poster_id ELSE c.helper_id END,
               CASE c.status WHEN 'awaiting_helpr' THEN 'The person who posted it' ELSE 'Your Helpr' END, false, NULL
          FROM public.job_guarantee_claims c
         WHERE (c.status = 'awaiting_helpr' AND c.helpr_answer_by > p_now AND c.helpr_answer_by <= p_now + interval '24 hours')
            OR (c.status = 'fixed' AND c.poster_answer_by > p_now AND c.poster_answer_by <= p_now + interval '24 hours')
        UNION ALL
        -- The fix day itself, then the grace after it (guarantee_sweep hands it to our team when the grace ends).
        SELECT 'guarantee_fix_day', c.id, c.job_id,
               ((c.fix_date + 1)::timestamp AT TIME ZONE 'America/Chicago') + v_grace,
               c.helper_id, c.poster_id, 'The person who posted it', false, c.fix_date
          FROM public.job_guarantee_claims c
         WHERE c.status = 'fix_scheduled' AND c.fix_date <= v_local::date
           AND ((c.fix_date + 1)::timestamp AT TIME ZONE 'America/Chicago') + v_grace > p_now
        UNION ALL
        -- JOB-172: a fix the poster asked for that is not sent yet.
        SELECT 'job_fix_owed', jb.id, jb.id, jb.revision_deadline, jb.helper_id, jb.customer_id, 'The person who posted it', false, NULL
          FROM public.jobs jb
         WHERE jb.status::text = 'revision_requested' AND jb.payment_status = 'escrow' AND jb.helper_id IS NOT NULL
           AND jb.revision_completed_at IS NULL
           AND jb.revision_deadline > p_now AND jb.revision_deadline <= p_now + interval '24 hours'
        UNION ALL
        -- A fix that was sent and is waiting on the poster.
        SELECT 'job_fix_check', jb.id, jb.id, jb.revision_acceptance_deadline, jb.customer_id, jb.helper_id, 'Your Helpr', false, NULL
          FROM public.jobs jb
         WHERE jb.status::text = 'revision_requested' AND jb.payment_status = 'escrow'
           AND jb.revision_completed_at IS NOT NULL
           AND jb.revision_acceptance_deadline > p_now AND jb.revision_acceptance_deadline <= p_now + interval '12 hours'
        UNION ALL
        -- JOB-272: the work looks finished and nobody marked it done. One nudge to the Helpr, an hour after the last of:
        -- Mark it done opening (30 minutes after they arrived), the planned end, and their newest after photo. The
        -- "deadline" is the planned end, so a photo added later never sends a second one; a set continue day is a new
        -- one. stalled-completion-reminder keeps asking both sides the next morning.
        SELECT 'job_mark_done', jb.id, jb.id, w.planned_end, jb.helper_id, jb.customer_id, 'the person who posted it', false, NULL
          FROM public.jobs jb
          LEFT JOIN public.job_continue_days cd ON cd.job_id = jb.id AND cd.status IN ('proposed', 'set')
         CROSS JOIN LATERAL (
           SELECT LEAST(jb.poster_confirmed_working_at, jb.helper_arrived_at) AS arrived_at,
                  (COALESCE(cd.new_date, jb.date_needed) + COALESCE(cd.new_start_time, jb.start_time))
                    AT TIME ZONE 'America/Chicago' AS planned_start) a
         CROSS JOIN LATERAL (
           SELECT COALESCE(a.planned_start, a.arrived_at)
                  + make_interval(mins => (COALESCE(jb.estimated_hours, 1) * 60)::integer) AS planned_end) w
         WHERE jb.status::text = 'in_progress' AND jb.payment_status = 'escrow'
           AND jb.helper_id IS NOT NULL AND jb.is_group_job IS NOT TRUE
           AND jb.helper_completed_at IS NULL AND jb.poster_completed_at IS NULL
           AND COALESCE(jb.poster_confirmed_arrival_at, jb.helper_arrival_verified_at) IS NOT NULL
           AND a.arrived_at IS NOT NULL
           -- A continue day waiting on an answer holds everything, as the morning ladder reads it.
           AND cd.status IS DISTINCT FROM 'proposed'
           AND NOT EXISTS (SELECT 1 FROM public.job_completion_nudges cn WHERE cn.job_id = jb.id)
           AND w.planned_end > p_now - interval '36 hours'
           AND p_now >= interval '1 hour' + GREATEST(a.arrived_at + interval '30 minutes', w.planned_end,
                 (SELECT max(o.created_at) FROM storage.objects o
                   WHERE o.bucket_id = 'proof-photos' AND o.name = ANY (jb.proof_after_urls)))
      ) d
      JOIN public.jobs j ON j.id = d.job_id
      LEFT JOIN public.profiles p ON p.user_id = d.other_id
     WHERE j.is_seed IS NOT TRUE
       AND d.to_id IS NOT NULL
       -- Guarantee waits hold while the money is moving elsewhere, as guarantee_sweep reads it.
       AND (d.step NOT LIKE 'guarantee%'
            OR (j.status::text <> 'cancelled'
                AND j.payment_status NOT IN ('chargeback', 'cancelling', 'refunded', 'released')))
     ORDER BY d.deadline
     LIMIT 500
  LOOP
    v_rung := CASE
      WHEN r.step IN ('job_fix_check', 'job_mark_done') THEN 1
      WHEN r.step = 'guarantee_fix_day' THEN CASE WHEN v_local::date > r.fix_date THEN 2 ELSE 1 END
      WHEN r.deadline <= p_now + interval '2 hours' THEN 2
      WHEN v_last_call AND r.deadline <= v_night_end + interval '30 minutes' THEN 2
      ELSE 1 END;
    CONTINUE WHEN EXISTS (SELECT 1 FROM public.needs_you_reminder_sends s
                           WHERE s.user_id = r.to_id AND s.step = r.step AND s.ref_id = r.ref_id
                             AND s.deadline = r.deadline AND s.rung >= v_rung);
    -- Never right on top of the offer itself.
    CONTINUE WHEN r.step = 'job_offer' AND EXISTS (
      SELECT 1 FROM public.notifications n
       WHERE n.user_id = r.to_id AND n.job_id = r.job_id AND n.title ILIKE '%job offer%'
         AND n.created_at > p_now - CASE WHEN v_rung = 1 THEN interval '2 hours' ELSE interval '30 minutes' END);

    v_by := to_char(r.deadline AT TIME ZONE 'America/Chicago', 'FMHH12:MI AM')
            || CASE WHEN (r.deadline AT TIME ZONE 'America/Chicago')::date = v_local::date THEN ' today' ELSE ' tomorrow' END;

    IF r.step = 'job_offer' THEN
      v_title := CASE WHEN v_rung = 1 THEN 'Answer your job offer' ELSE 'Job offer closes soon' END;
      v_body := CASE WHEN r.yes_pending
        THEN format('You said yes to "%s". Finish your setup by %s, or the offer closes.', r.what, v_by)
        ELSE format('%s offered you "%s". Accept or decline by %s, or the offer closes.', r.who, r.what, v_by) END;
    ELSIF r.step = 'jobs_refund_answer' THEN
      v_title := CASE WHEN v_rung = 1 THEN 'Answer the job refund request' ELSE 'Job refund request closes soon' END;
      v_body := format('%s asked for money back on "%s". Answer by %s, or our team decides.', r.who, r.what, v_by);
    ELSIF r.step = 'guarantee_helpr_answer' THEN
      v_title := CASE WHEN v_rung = 1 THEN 'Answer the Helpr Guarantee request' ELSE 'Guarantee answer due soon' END;
      v_body := format('%s says "%s" wasn''t done right. Tap Accept fix or Can''t fix by %s, or our team decides.', r.who, r.what, v_by);
    ELSIF r.step = 'guarantee_poster_answer' THEN
      v_title := CASE WHEN v_rung = 1 THEN 'Did your Helpr fix it?' ELSE 'Guarantee answer due soon' END;
      v_body := format('%s says "%s" is fixed. Tap It''s fixed or Still not right by %s. No answer counts as fixed.', r.who, r.what, v_by);
    ELSIF r.step = 'guarantee_fix_day' THEN
      v_title := CASE WHEN v_rung = 1 THEN 'Today is your fix day' ELSE 'Your fix is overdue' END;
      v_body := CASE WHEN v_rung = 1
        THEN format('You said you''d go back and fix "%s" today. Tap Mark fixed when it''s done.', r.what)
        ELSE format('You said you''d fix "%s" by yesterday. Tap Mark fixed by the end of today, or our team decides.', r.what) END;
    ELSIF r.step = 'job_fix_owed' THEN
      v_title := CASE WHEN v_rung = 1 THEN 'Fix still owed' ELSE 'Your fix is due soon' END;
      v_body := format('%s asked you to fix something on "%s". Tap Mark fixed by %s, or our team steps in and decides your pay.', r.who, r.what, v_by);
    ELSIF r.step = 'job_mark_done' THEN
      v_title := 'Ready to mark it done?';
      v_body := format('If you''re finished with "%s", tap Mark it done so %s can approve and your pay can go out.', r.what, r.who);
    ELSE
      v_title := 'Check the fix';
      v_body := format('%s sent the fix on "%s". Approve it or tap Something''s not right by %s. Your money stays held until then.', r.who, r.what, v_by);
    END IF;

    BEGIN
      INSERT INTO public.needs_you_reminder_sends (user_id, step, ref_id, deadline, rung, sent_at)
      VALUES (r.to_id, r.step, r.ref_id, r.deadline, v_rung, p_now);
      INSERT INTO public.notifications (user_id, title, message, type, link, job_id)
      VALUES (r.to_id, v_title, v_body,
              CASE WHEN r.step = 'job_offer' THEN 'new_offers' ELSE 'job_updates' END,
              CASE WHEN r.step IN ('job_fix_check', 'guarantee_poster_answer') THEN '/posts?job=' ELSE '/jobs?job=' END || r.job_id::text,
              r.job_id);
      v_sent := v_sent + 1;
    EXCEPTION WHEN OTHERS THEN
      -- The claim rolls back with the notice, so the next run retries it.
      PERFORM public.log_cron_defect('sweep_jobs_needs_you_reminders', r.step || ':' || r.ref_id::text, SQLERRM,
        jsonb_build_object('user_id', r.to_id, 'step', r.step, 'ref_id', r.ref_id, 'rung', v_rung));
    END;
  END LOOP;
  RETURN v_sent;
END;
$fn$;

REVOKE ALL ON FUNCTION public.sweep_jobs_needs_you_reminders(timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.sweep_jobs_needs_you_reminders(timestamptz) TO service_role;

-- Restated from 20261107174801.
CREATE OR REPLACE FUNCTION public.sweep_deadline_reminders(p_now timestamptz DEFAULT now())
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_book_by integer;
  v_needs_you integer;
  v_free_asks integer;
  v_last_call integer;
  v_jobs_needs_you integer;
  v_failed text[] := ARRAY[]::text[];
BEGIN
  BEGIN
    v_book_by := public.declutter_book_by_reminder_sweep(p_now);
  EXCEPTION WHEN OTHERS THEN
    v_failed := array_append(v_failed, 'book_by');
    PERFORM public.log_cron_defect('sweep_deadline_reminders', 'declutter_book_by_reminder_sweep', SQLERRM, NULL);
  END;
  BEGIN
    v_needs_you := public.sweep_needs_you_reminders(p_now);
  EXCEPTION WHEN OTHERS THEN
    v_failed := array_append(v_failed, 'needs_you');
    PERFORM public.log_cron_defect('sweep_deadline_reminders', 'sweep_needs_you_reminders', SQLERRM, NULL);
  END;
  -- A3-57: free asks whose time passed close with a notice; the giver is reminded before the earliest asked time.
  BEGIN
    v_free_asks := public.sweep_declutter_free_asks(p_now);
  EXCEPTION WHEN OTHERS THEN
    v_failed := array_append(v_failed, 'free_asks');
    PERFORM public.log_cron_defect('sweep_deadline_reminders', 'sweep_declutter_free_asks', SQLERRM, NULL);
  END;
  -- Owner 11-07: the reminder ~10 minutes before a Buy now hold ends.
  BEGIN
    v_last_call := public.declutter_buy_now_last_call_sweep(p_now);
  EXCEPTION WHEN OTHERS THEN
    v_failed := array_append(v_failed, 'buy_now_last_call');
    PERFORM public.log_cron_defect('sweep_deadline_reminders', 'declutter_buy_now_last_call_sweep', SQLERRM, NULL);
  END;
  -- CHANGED (JOB-462, JOB-172, JOB-296): the same reminders for Jobs.
  BEGIN
    v_jobs_needs_you := public.sweep_jobs_needs_you_reminders(p_now);
  EXCEPTION WHEN OTHERS THEN
    v_failed := array_append(v_failed, 'jobs_needs_you');
    PERFORM public.log_cron_defect('sweep_deadline_reminders', 'sweep_jobs_needs_you_reminders', SQLERRM, NULL);
  END;
  RETURN jsonb_build_object('book_by', v_book_by, 'needs_you', v_needs_you, 'free_asks', v_free_asks,
                            'buy_now_last_call', v_last_call, 'jobs_needs_you', v_jobs_needs_you)
         || CASE WHEN cardinality(v_failed) > 0 THEN jsonb_build_object('failed', to_jsonb(v_failed)) ELSE '{}'::jsonb END;
END;
$fn$;

REVOKE ALL ON FUNCTION public.sweep_deadline_reminders(timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.sweep_deadline_reminders(timestamptz) TO service_role;

-- Restated from 20261217110430.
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
    -- CHANGED 20261209235000 (owner 12-09, job visits): every visit notice, both ways, and the 2-hour reminder.
    WHEN p_type = 'job_updates' AND p_title IN ('Visit request', 'Visit confirmed', 'New visit time suggested',
      'Visit request declined', 'Visit time declined', 'Visit cancelled', 'Visit called off', 'Visit in 2 hours') THEN 'job_updates'
    -- CHANGED 20261203183925 (JOB-371): review-nag-cron's two reminders, emailed under the Reviews switch.
    WHEN p_type = 'review' AND p_title IN ('How was your experience?', 'Last reminder — how was your experience?') THEN 'review'
    -- CHANGED 20261217110430 (JOB-377): the review notices themselves, held and revealed, under the Reviews switch.
    WHEN p_type = 'review' AND (p_title IN ('You have a new review') OR p_title LIKE 'New review from %') THEN 'review'
    -- CHANGED 20261203220649 (JOB-169): a direct offer (notify_helper_on_direct_offer), under the Job offers switch.
    WHEN p_type = 'new_offers' AND p_title IN ('You got a direct job offer!', 'New job offer') THEN 'new_offers'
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
    -- CHANGED (JOB-180): the offer's endings reach members outside the app too, under Job updates: the poster's
    -- "<name> accepted your offer" (complete_job_accept), the Helpr's "Offer withdrawn" (rpc_poster_withdraw_offer)
    -- and "You lost a job offer" (expire_unanswered_offers / expire_pending_direct_offers, type 'expired'), and the
    -- Helpr's "Two jobs booked at the same time" (notify_helpr_of_booking_clash).
    WHEN p_type = 'job_updates' AND p_title LIKE '% accepted your offer' THEN 'job_updates'
    WHEN p_type = 'job_updates' AND p_title IN ('Offer withdrawn', 'Two jobs booked at the same time') THEN 'job_updates'
    WHEN p_type = 'expired' AND p_title IN ('You lost a job offer') THEN 'job_updates'
    -- CHANGED (JOB-172): a job refund request and its answers (Declutter's own refund notices are other types).
    WHEN p_type IN ('payment', 'job_updates') AND p_title IN ('Refund request', 'Refund agreed', 'Your refund request goes to our team', 'Offer to come back and finish', 'Refund request withdrawn') THEN 'job_updates'
    -- CHANGED (JOB-276): these two are written by the database now (20261221203130); create-notification emailed them.
    WHEN p_type = 'success' AND p_title = 'Arrival confirmed' THEN p_type
    WHEN p_type = 'info' AND p_title LIKE '% started work' THEN p_type
    -- CHANGED (JOB-296): every step of a Helpr Guarantee request.
    WHEN p_type IN ('job_update', 'job_updates') AND p_title IN ('The person who posted the job says it wasn''t done right', 'Your Helpr says they can''t fix it', 'Your Helpr will come back to fix it', 'Your Helpr says it''s fixed', 'They say it''s fixed', 'They say it''s still not right', 'Your Helpr Guarantee request is now a dispute', 'The Helpr Guarantee request is now a dispute', 'The Helpr Guarantee request is closed', 'Your Helpr Guarantee request is closed') THEN 'job_updates'
    -- CHANGED (JOB-462, JOB-172, JOB-296): the deadline reminders sweep_jobs_needs_you_reminders sends.
    WHEN p_type = 'new_offers' AND p_title IN ('Answer your job offer', 'Job offer closes soon') THEN 'new_offers'
    WHEN p_type = 'job_updates' AND p_title IN ('Answer the Helpr Guarantee request', 'Did your Helpr fix it?', 'Guarantee answer due soon', 'Today is your fix day', 'Your fix is overdue', 'Fix still owed', 'Your fix is due soon', 'Check the fix', 'Answer the job refund request', 'Job refund request closes soon') THEN 'job_updates'
    ELSE NULL
  END;
$fn$;

-- Restated from 20261217110650.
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
    -- CHANGED (Q4-98 DEC-456): declutter_notify_strict files the checkout reminders as 'declutter_sales'
    -- (declutter_notice_type), so 'payment' alone never matched one. The free-claim pickup reminders are the same step.
    WHEN p_type IN ('payment', 'declutter_sales') AND p_title IN ('Check out within 24 hours', '2 hours left to check out',
                                                                  'Choose a pickup within 24 hours', '2 hours left to choose a pickup') THEN 'needs_you'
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
    -- CHANGED (JOB-462, JOB-172, JOB-296): the Jobs deadline reminders, and the notices that start those clocks.
    WHEN p_type = 'new_offers' AND p_title IN ('Answer your job offer', 'Job offer closes soon') THEN 'job_offer'
    WHEN p_type = 'job_updates' AND p_title IN ('Answer the Helpr Guarantee request', 'Did your Helpr fix it?', 'Guarantee answer due soon', 'Today is your fix day', 'Your fix is overdue', 'Fix still owed', 'Your fix is due soon', 'Check the fix', 'Answer the job refund request', 'Job refund request closes soon') THEN 'needs_you'
    WHEN p_type = 'payment' AND p_title = 'Refund request' AND p_job_id IS NOT NULL THEN 'needs_you'
    WHEN p_type IN ('job_update', 'job_updates') AND p_title IN ('The person who posted the job says it wasn''t done right', 'Your Helpr says it''s fixed', 'They say it''s still not right') THEN 'needs_you'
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
    -- JOB-449: the expiry notice's title is now 'Your job expired'; the old title stays for rows already written.
    WHEN p_type = 'job_updates' AND p_title IN ('Job auto-cancelled', 'Your job expired') THEN 'job_cancelled'
    WHEN p_type = 'warning' AND p_title IN ('Your payout didn''t go through', 'Payout account needs attention',
                                            'Payment failed', 'Your bank payment failed', 'Job payment failed')
      THEN 'money_problem'
    -- CHANGED 20261217110640 (JOB-529): the failed-bank job notices moved off 'warning' (the poster's to 'payment', the
    -- Helpr's to 'job_updates'); they text exactly as before.
    WHEN p_type = 'payment' AND p_title IN ('Payment failed', 'Your bank payment failed') THEN 'money_problem'
    WHEN p_type = 'job_updates' AND p_title = 'Job payment failed' THEN 'money_problem'
    WHEN p_type = 'payment' AND p_title = 'A refund didn''t go through' THEN 'money_problem'
    WHEN p_type = 'financial_alerts' AND p_title IN ('Payout account required', 'We couldn''t send your payout') THEN 'money_problem'
    -- Back-out reminders moved from 'warning' to 'job_updates' and are still never texted: ahead of the catch-all.
    WHEN p_type = 'job_updates' AND p_title IN ('Offer declined', 'Offer expired', 'Your Helpr didn''t confirm',
                                                'Your Helpr hasn''t confirmed yet', 'A Helpr on your crew hasn''t confirmed yet',
                                                'A crew Helpr hasn''t confirmed yet')
      THEN NULL
    -- JOB-632: the day-before confirm asks (missing them reposts the job) get their own words, ahead of the catch-all.
    WHEN p_type IN ('job_update', 'job_updates') AND p_title IN ('Still on for tomorrow?', 'Still on for today?', 'Confirm you''ll be there', 'Please confirm')
      THEN 'confirm_day'
    -- Other updates on the member's own job.
    WHEN p_type IN ('job_updates', 'job_update', 'work_status', 'expired') AND p_job_id IS NOT NULL THEN 'job_update'
    WHEN p_type IN ('info', 'success') AND p_job_id IS NOT NULL THEN 'job_update'
    ELSE NULL
  END;
$fn$;

REVOKE ALL ON FUNCTION public.jobs_notice_email_type(text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.jobs_notice_email_type(text, text) TO service_role;
REVOKE ALL ON FUNCTION public.sms_kind_for(text, text, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.sms_kind_for(text, text, uuid) TO service_role;
