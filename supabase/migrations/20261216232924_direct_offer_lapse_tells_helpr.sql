-- JOB-186 (Jobs deep audit 12-03): a Helpr whose direct offer runs out is told, like a hire offer's Helpr.
-- Restates expire_pending_direct_offers from 20261109211412_notices_plain_back_office_words.sql (its newest body),
-- adding offered_to_helper_id to the RETURNING and one more notice CTE (told_plain) for every expired offer whose
-- Helpr has no job_accept_pending row. Nothing else changes: the poster's notice, the pending-row notice, the count.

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
                       || '" expired before your payout setup and ID check were done, so it went back to everyone. No strike. Finish both so you can accept the next offer.'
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

REVOKE ALL ON FUNCTION public.expire_pending_direct_offers() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.expire_pending_direct_offers() TO service_role;
