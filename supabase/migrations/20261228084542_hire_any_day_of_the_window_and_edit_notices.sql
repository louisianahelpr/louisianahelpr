-- JPO-09 and JPO-18 (audit 2026-12-27).
--
-- JPO-09: on an "any day this week" job (jobs.date_window_end) the poster could hire nobody once the FIRST day had gone,
-- though the post says every day through the last one is fine and people keep applying until then (Q2408): the hire reads
-- date_needed alone. The poster now picks the day in the Hire sheet and accept_application_on_day books it, any day of the
-- window still ahead, by the rule a move to a suggested day already uses (job_day_can_be_booked, 2 hours' notice). An
-- offer nobody accepts gives the other days back (job_held_date_windows), as a suggested time does.
-- A direct offer on such a job had the same mistake three times: its clock was cut at the first day's start, its accept
-- was refused after it, and it booked a day already gone. All three read the window; the accept books the day
-- window_booked_day picks: the first one a full 24 hours away, because a poster who cancels closer than that pays a fee
-- and takes a strike, and here the Helpr's tap sets the day, not the poster (review F1). The offer names that day before
-- the tap, and both people are told it after. accept_application itself is unchanged: an older app books the first day, or is told to move it.
--
-- JPO-18: the poster is told "We'll tell them what changed", but one notice an hour (20261021111723, for small fixes)
-- also swallowed a new day, time or place. Those always reach the people who applied now; wording still waits its hour.
--
-- Base texts: the definitions production runs on 2026-12-28 (md5 of pg_get_functiondef equal to every migration replayed).
-- Replay-safe: CREATE OR REPLACE, grants restated. Proof: src/test/pglite/windowHiresAndEditNotices.pglite.mjs.

-- Review N2: the day a Helpr said yes to, kept with a yes that waits on their bank or ID setup.
ALTER TABLE public.job_accept_pending ADD COLUMN IF NOT EXISTS agreed_day date;
COMMENT ON COLUMN public.job_accept_pending.agreed_day IS
  'The day an "any day this week" offer showed when the Helpr said yes. It is booked for that day or not at all (offer_day_still_right).';

-- Review N3: does this Helpr already have a job at that time? The rule a schedule change is refused by
-- (respond_job_schedule_change, helpr_booking_clashes): an accepted job or crew seat not done yet, both with a start time.
CREATE OR REPLACE FUNCTION public.helpr_busy_at(p_helper uuid, p_day date, p_start time without time zone, p_hours numeric)
 RETURNS boolean
 LANGUAGE sql
 STABLE
 SECURITY DEFINER
 SET search_path TO 'public'
AS $fn$
  SELECT p_helper IS NOT NULL AND p_day IS NOT NULL AND p_start IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.jobs o
     WHERE o.date_needed = p_day
       AND o.start_time IS NOT NULL
       AND ((o.helper_id = p_helper
             AND o.status::text IN ('accepted', 'in_progress')
             AND o.helper_confirmed_at IS NOT NULL
             AND o.helper_completed_at IS NULL)
            OR (o.status::text IN ('open', 'accepted', 'in_progress')
                AND EXISTS (SELECT 1 FROM public.group_job_helpers g
                             WHERE g.job_id = o.id AND g.helper_id = p_helper
                               AND g.status = 'accepted'
                               AND g.helper_completed_at IS NULL)))
       AND (p_day + p_start, p_day + p_start + make_interval(mins => round(COALESCE(p_hours, 1) * 60)::int))
           OVERLAPS
           (o.date_needed + o.start_time, o.date_needed + o.start_time + make_interval(mins => round(COALESCE(o.estimated_hours, 1) * 60)::int)));
$fn$;
REVOKE ALL ON FUNCTION public.helpr_busy_at(uuid, date, time without time zone, numeric) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.helpr_busy_at(uuid, date, time without time zone, numeric) TO service_role;

-- The day a direct offer on an "any day this week" job books when the Helpr says yes, of the days still ahead:
--   1. the first day at least 24 hours off by the cancellation fee's own clock (job_hours_until_start; no time = the
--      day's midnight): the poster can still cancel it for nothing;
--   2. else the last day the ordinary hire would allow (job_day_can_be_booked: 2 hours' notice): cancelling costs 25%;
--   3. else the last day left, though it starts within 2 hours: cancelling costs 50%, so it never beats another day.
-- Inside each, a day the Helpr has no other job at that time on comes first. Review N7: the notice wins over the clash.
-- A clash is the Helpr's to weigh: the card names the day AND the clash before the yes, and saying no is free. A day too
-- near is the poster's cost, set by someone else's tap. So a free day 3 hours off loses to tomorrow with a clash.
-- The app asks my_direct_offer_day; windowBookedDay (src/lib/offerDeadline.ts) is the same rule without the Helpr's
-- other jobs, for the poster's Hire sheet.
CREATE OR REPLACE FUNCTION public.window_booked_day(p_first date, p_last date, p_start time without time zone, p_helper uuid, p_hours numeric)
 RETURNS date
 LANGUAGE sql
 STABLE
 SET search_path TO 'public'
AS $fn$
  SELECT x.day
    FROM (SELECT d::date AS day,
                 public.helpr_busy_at(p_helper, d::date, p_start, p_hours) AS busy,
                 CASE WHEN public.job_hours_until_start(d::date, p_start, now()) >= 24 THEN 1
                      WHEN public.job_day_can_be_booked(d::date, p_start) THEN 2
                      ELSE 3 END AS notice
            FROM generate_series(p_first, p_last, interval '1 day') AS d
           WHERE public.job_offer_cutoff(d::date, p_start) > now()) x
   ORDER BY x.notice, x.busy, CASE WHEN x.notice = 1 THEN x.day END, x.day DESC
   LIMIT 1;
$fn$;
REVOKE ALL ON FUNCTION public.window_booked_day(date, date, time without time zone, uuid, numeric) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.window_booked_day(date, date, time without time zone, uuid, numeric) TO service_role;

-- Review N2: may this offer still be booked for the day its Helpr was shown? Only while it is the day the rule above
-- gives. One exception: the poster's card was charged for this very yes in the last 10 minutes, and the clock passed the
-- 24-hour mark in between; a charge never ends in "the day changed", so the day shown is kept while it is still ahead.
CREATE OR REPLACE FUNCTION public.offer_day_still_right(p_job_id uuid, p_helper uuid, p_day date)
 RETURNS boolean
 LANGUAGE sql
 STABLE
 SECURITY DEFINER
 SET search_path TO 'public'
AS $fn$
  -- No Helpr or no day named is never a yes (Q140): a null day was "still right" on any one-day job.
  SELECT p_helper IS NOT NULL AND p_day IS NOT NULL AND COALESCE((
    SELECT j.date_window_end IS NULL
        OR p_day = public.window_booked_day(j.date_needed, j.date_window_end, j.start_time, p_helper, j.estimated_hours)
        OR (p_day BETWEEN j.date_needed AND j.date_window_end
            AND public.job_offer_cutoff(p_day, j.start_time) > now()
            AND EXISTS (SELECT 1 FROM public.job_card_holds h
                         WHERE h.job_id = j.id AND h.state = 'captured' AND h.updated_at > now() - interval '10 minutes'))
      FROM public.jobs j WHERE j.id = p_job_id), false);
$fn$;
REVOKE ALL ON FUNCTION public.offer_day_still_right(uuid, uuid, date) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.offer_day_still_right(uuid, uuid, date) TO service_role;

CREATE OR REPLACE FUNCTION public.accept_application_on_day(p_application_id uuid, p_day date, p_deadline timestamp with time zone, p_offer_message text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_job_id uuid;
  v_helper uuid;
  v_job record;
BEGIN
  SELECT a.job_id, a.helper_id INTO v_job_id, v_helper FROM public.applications a WHERE a.id = p_application_id;
  IF v_job_id IS NULL THEN
    RAISE EXCEPTION 'application_not_found';
  END IF;
  -- The lock accept_application takes, before the job row (its own order): the two never wait on each other.
  PERFORM pg_advisory_xact_lock(hashtext('helpr_schedule:' || v_helper::text));
  SELECT j.customer_id, j.status::text AS status, j.date_needed, j.date_window_end, j.start_time
    INTO v_job FROM public.jobs j WHERE j.id = v_job_id FOR UPDATE;
  IF v_job.customer_id IS DISTINCT FROM auth.uid() THEN
    RAISE EXCEPTION 'not_authorized';
  END IF;
  IF v_job.status IS DISTINCT FROM 'open' THEN
    RAISE EXCEPTION 'job_not_open';
  END IF;
  -- Every other check (the application, a block, the answer-by time) is accept_application's, below.
  IF p_day IS NULL OR p_day < v_job.date_needed OR p_day > COALESCE(v_job.date_window_end, v_job.date_needed) THEN
    RAISE EXCEPTION 'day_not_in_window' USING ERRCODE = '22023', HINT = 'Pick one of the days this job was posted for.';
  END IF;
  IF p_day <> v_job.date_needed THEN
    IF NOT public.job_day_can_be_booked(p_day, v_job.start_time) THEN
      RAISE EXCEPTION 'job_starts_too_soon';
    END IF;
    -- The other days come back if this offer ends without an accept (JOBS-02, as accept_application_at_suggested_time).
    INSERT INTO public.job_held_date_windows (job_id, first_day, first_start, window_end, offered_day, offered_start)
    VALUES (v_job_id, v_job.date_needed, v_job.start_time, v_job.date_window_end, p_day, v_job.start_time)
    ON CONFLICT (job_id) DO UPDATE SET first_day = EXCLUDED.first_day, first_start = EXCLUDED.first_start, window_end = EXCLUDED.window_end,
      offered_day = EXCLUDED.offered_day, offered_start = EXCLUDED.offered_start, created_at = now();
    UPDATE public.jobs SET date_needed = p_day WHERE id = v_job_id;
  END IF;
  PERFORM public.accept_application(p_application_id, p_deadline, p_offer_message);
END;
$fn$;
REVOKE ALL ON FUNCTION public.accept_application_on_day(uuid, date, timestamp with time zone, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.accept_application_on_day(uuid, date, timestamp with time zone, text) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.direct_accept_block_reason(p_job_id uuid, p_helper uuid)
 RETURNS text
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
 SET "TimeZone" TO 'America/Chicago'
AS $function$
DECLARE
  v_job record;
  v_profile record;
BEGIN
  SELECT j.status::text AS status, j.helper_id, j.customer_id, j.offered_to_helper_id,
         j.direct_offer_status, j.direct_offer_expires_at, j.parent_job_id, j.is_seed,
         j.date_needed, j.date_window_end, j.start_time, j.expires_at, j.payment_status, COALESCE(j.credential_tier, 0) AS credential_tier
    INTO v_job
    FROM public.jobs j
   WHERE j.id = p_job_id;
  IF NOT FOUND THEN
    RETURN 'job_not_found';
  END IF;
  -- the offer itself
  IF v_job.status IS DISTINCT FROM 'open' OR v_job.helper_id IS NOT NULL
     OR v_job.offered_to_helper_id IS DISTINCT FROM p_helper
     OR v_job.direct_offer_status IS DISTINCT FROM 'pending' THEN
    RETURN 'offer_not_active';
  END IF;
  IF v_job.direct_offer_expires_at IS NOT NULL AND v_job.direct_offer_expires_at < now() THEN
    RETURN 'offer_expired';
  END IF;
  -- enforce_application_job_state's refusals
  IF v_job.customer_id IS NULL OR v_job.customer_id = p_helper THEN
    RETURN 'offer_not_active';
  END IF;
  IF public.are_users_blocked(p_helper, v_job.customer_id) THEN
    RETURN 'applicant_blocked';
  END IF;
  IF v_job.parent_job_id IS NOT NULL
     -- Q552: a test account may still accept a test job's direct offer.
     OR (COALESCE(v_job.is_seed, false) AND public.seed_hidden_for(p_helper)) THEN
    RETURN 'offer_not_active';
  END IF;
  -- Q1401: the listing closes at the start, as enforce_application_job_state.
  IF v_job.date_needed IS NOT NULL
     -- JPO-09: an "any day this week" job can be answered until its LAST day, as it can be applied to (Q2408).
     AND public.job_offer_cutoff(COALESCE(v_job.date_window_end, v_job.date_needed), v_job.start_time) <= now() THEN
    RETURN 'job_date_has_passed';
  END IF;
  IF v_job.expires_at IS NOT NULL AND v_job.expires_at <= now() THEN
    RETURN 'job_expired';
  END IF;
  -- funded (enforce_job_funded_before_award; the server path skips it)
  IF NOT public.job_payment_is_listed(v_job.payment_status::text) THEN
    RETURN 'job_not_funded';
  END IF;
  -- Review N2: a yes given to one day of the week is never finished on another. Asked here so the card is not charged for it.
  IF v_job.date_window_end IS NOT NULL
     AND EXISTS (SELECT 1 FROM public.job_accept_pending p
                  WHERE p.job_id = p_job_id AND p.helper_id = p_helper AND p.agreed_day IS NOT NULL
                    AND NOT public.offer_day_still_right(p_job_id, p_helper, p.agreed_day)) THEN
    RETURN 'offer_day_changed';
  END IF;
  -- enforce_application_credential_tier
  IF v_job.credential_tier > 0
     AND COALESCE(public.get_user_credential_tier(p_helper), 0) < v_job.credential_tier THEN
    RETURN 'credential_tier_required';
  END IF;
  -- enforce_ban_gate (is_caller_banned's predicate, for this Helpr) and block_shadowbanned_applications
  SELECT p.ban_status, p.auto_suspended_until INTO v_profile FROM public.profiles p WHERE p.user_id = p_helper;
  IF v_profile.ban_status IN ('banned', 'temp_banned', 'permanently_banned')
     AND (v_profile.ban_status <> 'temp_banned' OR v_profile.auto_suspended_until IS NULL
          OR v_profile.auto_suspended_until > now()) THEN
    RETURN 'account_restricted';
  END IF;
  IF public.is_helper_shadowbanned(p_helper) THEN
    RETURN 'account_restricted';
  END IF;
  RETURN NULL;
END;
$function$
;
REVOKE ALL ON FUNCTION public.direct_accept_block_reason(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.direct_accept_block_reason(uuid, uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.restart_direct_offer_clock_on_funding()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
BEGIN
  IF NEW.direct_offer_status = 'pending'
     AND NEW.direct_offer_expires_at IS NOT NULL
     AND public.job_payment_is_listed(NEW.payment_status)
     -- First arrival of the money only (review #2): a cancel claim put back
     -- (escrow -> cancelling -> escrow) keeps the window already running.
     AND (OLD.payment_status IS NULL
          OR OLD.payment_status IN ('unpaid', 'abandoned', 'failed'))
  THEN
    -- Never past the job's start cutoff (review #3); LEAST ignores the NULL
    -- cutoff of a job with no date.
    NEW.direct_offer_expires_at := LEAST(
      now() + GREATEST(
        OLD.direct_offer_expires_at - OLD.created_at,
        interval '55 minutes'
      ),
      public.job_offer_cutoff(COALESCE(NEW.date_window_end, NEW.date_needed), NEW.start_time)
    );
  END IF;
  RETURN NEW;
END;
$function$
;
REVOKE ALL ON FUNCTION public.restart_direct_offer_clock_on_funding() FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.notify_helper_on_direct_offer()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_poster_name text;
  v_by text;
BEGIN
  IF NEW.offered_to_helper_id IS NOT NULL
     AND NEW.direct_offer_status = 'pending'
     -- No notice for a job whose money has not arrived (owner, 2026-10-17).
     AND public.job_payment_is_listed(NEW.payment_status)
     -- Only a live job's offer is news (review #4: not a pending_approval or
     -- cancelled row).
     AND NEW.status::text = 'open'
     -- Money that arrives after the job's start cutoff cannot be answered in
     -- time: no notice about an offer nobody can accept (review #3).
     AND (NEW.date_needed IS NULL
          OR public.job_offer_cutoff(COALESCE(NEW.date_window_end, NEW.date_needed), NEW.start_time) > now())
     AND (
       TG_OP = 'INSERT'
       -- The money just arrived for the FIRST time: the notice that waited
       -- for it goes out now. "Never paid" is the set a job leaves only when
       -- money arrives (NULL, unpaid, abandoned, failed), NOT "anything not
       -- funded": escrow -> cancelling -> escrow (cancel_escrow putting a
       -- cancel claim back) is the same money, already announced (review #2).
       OR OLD.payment_status IS NULL
       OR OLD.payment_status IN ('unpaid', 'abandoned', 'failed')
       -- A funded job's offer moved to a different Helpr.
       OR OLD.offered_to_helper_id IS DISTINCT FROM NEW.offered_to_helper_id
     )
     -- CMP-4: an instant booking is not an offer to answer. rpc_instant_book
     -- tells the Helpr "You're booked" in its own words.
     AND NEW.instant_decline_until IS NULL
     -- A job booked from an agreed quote, offered to its quoter: paying hires
     -- them (quote_job_funded_hires_quoter), which sends the one notice.
     AND NOT public.quote_job_offered_to_quoter(NEW.id, NEW.offered_to_helper_id)
  THEN
    SELECT public.member_display_name(full_name, 'Someone') INTO v_poster_name
      FROM public.profiles WHERE user_id = NEW.customer_id;

    -- Audit 11-01 JA-58: no dollar figure (the budget is not what a Helpr takes home, owner 10-25; the job page
    -- shows the take-home), the answer-by time in Louisiana time, and the job page, not the list. Owner 11-01:
    -- the notice ends with the next step and its deadline. The title stays: sms_kind_for keys the offer text on it.
    IF NEW.direct_offer_expires_at IS NOT NULL AND NEW.direct_offer_expires_at > now() THEN
      v_by := ' by ' || replace(to_char(NEW.direct_offer_expires_at AT TIME ZONE 'America/Chicago', 'Dy FMHH12:MI AM'), ':00 ', ' ');
    END IF;
    INSERT INTO public.notifications (user_id, title, message, type, link, job_id)
    VALUES (
      NEW.offered_to_helper_id,
      'You got a direct job offer!',
      v_poster_name || ' offered you "' || NEW.title || '". Next: accept' || COALESCE(v_by, ' soon')
        || ', or the offer expires. The job page shows what you''d take home.',
      'new_offers',
      '/jobs/' || NEW.id::text,
      NEW.id
    );
  END IF;
  RETURN NEW;
END;
$function$
;
REVOKE ALL ON FUNCTION public.notify_helper_on_direct_offer() FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.complete_direct_offer_accept(p_job_id uuid, p_helper uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_customer uuid;
  v_pay text;
  v_app_id   uuid;
  v_first date;
  v_last date;
  v_start time;
  v_title text;
  v_hours numeric;
  v_day date;
  v_when text;
BEGIN
  -- Locked here too (both callers already hold it; re-taking it is free), so
  -- this function is race-safe on its own reading (scripts/check-race-class.mjs).
  SELECT j.customer_id, j.payment_status, j.date_needed, j.date_window_end, j.start_time, j.title, j.estimated_hours INTO v_customer, v_pay, v_first, v_last, v_start, v_title, v_hours FROM public.jobs j WHERE j.id = p_job_id FOR UPDATE;
  -- Q1919: the per-Helpr schedule lock respond_job_schedule_change takes, so
  -- this hire and a schedule change for the same Helpr take turns (the second
  -- sees the first's committed booking). Taken right after the job row, which
  -- every caller already holds (respond_to_direct_offer, the
  -- quote_job_funded_hires_quoter trigger, complete_pending_accepts_on_setup),
  -- so it cannot come first. No wait cycle with respond_job_schedule_change:
  -- that job is open with no Helpr on it (the UPDATE below requires it), and
  -- respond_job_schedule_change waits for this lock only while holding a job
  -- booked to this Helpr and locks only such jobs (or a crew job they have a
  -- seat on) after it.
  PERFORM pg_advisory_xact_lock(hashtext('helpr_schedule:' || p_helper::text));
  IF public.are_users_blocked(p_helper, v_customer) THEN
    RAISE EXCEPTION 'applicant_blocked' USING ERRCODE = '42501';
  END IF;
  -- Everything else the applications gates would have refused in a user
  -- session, checked here because this runs in a server context too.
  IF public.direct_accept_block_reason(p_job_id, p_helper) IS NOT NULL THEN
    RETURN NULL;
  END IF;
  -- ID once (owner 2026-10-20): payout setup and the identity rule, from the
  -- one helper every accept reads. Every caller already asked it
  -- (respond_to_direct_offer, quote_job_funded_hires_quoter,
  -- complete_pending_accepts_on_setup); asked again here so no future caller
  -- can book an unready Helpr through this completion.
  IF public.helper_accept_block_reason(p_helper) IS NOT NULL THEN
    RETURN NULL;
  END IF;
  -- Q2399: a card hold is never a hire. direct_accept_block_reason lets a
  -- held job's offer be answered; it completes only once capture_hold (or the
  -- card-hold sweep) has charged the card and moved the job to escrow. Read
  -- under the row lock taken above.
  IF v_pay = 'held' THEN
    RETURN NULL;
  END IF;

  -- JPO-09: an "any day this week" job is booked for one day (window_booked_day).
  -- Written with the hire itself, below, so the people who applied are not told the poster edited the job.
  -- The day the Helpr said yes to, when we have it (checked just above); an older app sends none.
  IF v_last IS NOT NULL THEN
    v_day := COALESCE((SELECT p.agreed_day FROM public.job_accept_pending p WHERE p.job_id = p_job_id AND p.helper_id = p_helper),
                      public.window_booked_day(v_first, v_last, v_start, p_helper, v_hours));
  END IF;

  -- The real applications row the synthetic 'direct-<id>' card stood in for.
  -- ON CONFLICT covers a Helpr who also applied before the offer landed.
  INSERT INTO public.applications (job_id, helper_id, message, status)
  VALUES (p_job_id, p_helper, NULL, 'accepted')
  ON CONFLICT (job_id, helper_id) DO UPDATE SET status = 'accepted'
  RETURNING id INTO v_app_id;

  UPDATE public.jobs
     SET status = 'accepted',
         helper_id = p_helper,
         date_needed = COALESCE(v_day, date_needed),
         direct_offer_status = 'accepted',
         response_deadline = NULL,
         direct_offer_expires_at = NULL
   WHERE id = p_job_id
     AND status = 'open'
     AND helper_id IS NULL
     AND offered_to_helper_id = p_helper
     AND direct_offer_status = 'pending';
  IF NOT FOUND THEN
    RAISE EXCEPTION 'offer_not_active';  -- undoes the applications row above
  END IF;

  IF NOT public.complete_job_accept(p_job_id) THEN
    RAISE EXCEPTION 'offer_not_active';
  END IF;
  -- The post said "any day", so the day it became is told to both of them (complete_job_accept's notice names none).
  IF v_day IS NOT NULL THEN
    v_when := to_char(v_day, 'Dy, Mon FMDD')
      || CASE WHEN v_start IS NOT NULL THEN ' at ' || replace(to_char(v_start, 'FMHH12:MI AM'), ':00 ', ' ') ELSE '' END;
    INSERT INTO public.notifications (user_id, title, message, type, link, job_id)
    SELECT x.who, 'The day is set',
           '"' || COALESCE(v_title, 'Your job') || '" is booked for ' || v_when || '.',
           'job_updates', x.link, p_job_id
      FROM (VALUES (v_customer, '/posts?job=' || p_job_id::text), (p_helper, '/jobs/' || p_job_id::text)) AS x(who, link)
     WHERE x.who IS NOT NULL;
  END IF;
  RETURN jsonb_build_object('action', 'accepted', 'application_id', v_app_id, 'booked_day', v_day);
END;
$function$
;
REVOKE ALL ON FUNCTION public.complete_direct_offer_accept(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.complete_direct_offer_accept(uuid, uuid) TO service_role;

-- Review N2, N7: the day the caller's own offer would book now, and whether they already have a job at that time, for the
-- card to say both before the yes: {"day": "2026-12-30", "clash": false}. NULL on a one-day job.
CREATE OR REPLACE FUNCTION public.my_direct_offer_day(p_job_id uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SECURITY DEFINER
 SET search_path TO 'public'
AS $fn$
  SELECT jsonb_build_object('day', x.day, 'clash', public.helpr_busy_at(j.offered_to_helper_id, x.day, j.start_time, j.estimated_hours))
    FROM public.jobs j
    CROSS JOIN LATERAL (SELECT public.window_booked_day(j.date_needed, j.date_window_end, j.start_time, j.offered_to_helper_id, j.estimated_hours) AS day) x
   WHERE x.day IS NOT NULL AND j.id = p_job_id AND j.offered_to_helper_id = (SELECT auth.uid()) AND j.status::text = 'open'
     AND j.direct_offer_status = 'pending' AND j.date_window_end IS NOT NULL;
$fn$;
REVOKE ALL ON FUNCTION public.my_direct_offer_day(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.my_direct_offer_day(uuid) TO authenticated, service_role;

-- Review N2: the yes, with the day the card showed. A different day now = a plain refusal, before any charge. The day is
-- kept on job_accept_pending, which the finish reads; the hire itself clears that row (clear_job_accept_pending), a yes
-- that waits on setup keeps it. Every other check is respond_to_direct_offer's own. Same lock order: profile, then job.
CREATE OR REPLACE FUNCTION public.accept_direct_offer_on_day(p_job_id uuid, p_day date)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $fn$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_week boolean;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;
  PERFORM 1 FROM public.profiles WHERE user_id = v_uid FOR SHARE;
  SELECT j.date_window_end IS NOT NULL INTO v_week
    FROM public.jobs j
   WHERE j.id = p_job_id AND j.offered_to_helper_id = v_uid AND j.status::text = 'open' AND j.direct_offer_status = 'pending'
     FOR UPDATE;
  IF v_week THEN
    IF p_day IS NULL OR NOT public.offer_day_still_right(p_job_id, v_uid, p_day) THEN
      RAISE EXCEPTION 'offer_day_changed' USING ERRCODE = '22023', HINT = 'Look at the offer again: it books another day now.';
    END IF;
    INSERT INTO public.job_accept_pending (job_id, helper_id, agreed_day)
    VALUES (p_job_id, v_uid, p_day)
    ON CONFLICT (job_id) DO UPDATE SET helper_id = EXCLUDED.helper_id, agreed_day = EXCLUDED.agreed_day;
  END IF;
  RETURN public.respond_to_direct_offer(p_job_id, true);
END;
$fn$;
REVOKE ALL ON FUNCTION public.accept_direct_offer_on_day(uuid, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.accept_direct_offer_on_day(uuid, date) TO authenticated, service_role;

-- Review N2: a yes that waited on setup, whose day is no longer the one it would book: it ends and the Helpr is told, as
-- when the poster changes the job (clear_job_accept_pending). The offer stays theirs. Only once their setup is done:
-- until then nothing would be booked anyway. Run when setup finishes and by card-hold-sweep. Returns how many ended.
CREATE OR REPLACE FUNCTION public.end_accepts_whose_day_changed(p_helper uuid)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $fn$
DECLARE
  r record;
  v_n integer := 0;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.job_accept_pending p WHERE p.helper_id = p_helper AND p.agreed_day IS NOT NULL)
     OR public.helper_accept_block_reason(p_helper) IS NOT NULL THEN
    RETURN 0;
  END IF;
  -- Each job is locked before its waiting yes, as every accept does: a new yes on the same offer
  -- (accept_direct_offer_on_day) is waited for, then judged on its own day.
  FOR r IN
    SELECT j.id, j.title FROM public.jobs j
     WHERE j.id IN (SELECT p.job_id FROM public.job_accept_pending p WHERE p.helper_id = p_helper AND p.agreed_day IS NOT NULL)
     ORDER BY j.id FOR SHARE
  LOOP
    DELETE FROM public.job_accept_pending p
     WHERE p.job_id = r.id AND p.helper_id = p_helper AND p.agreed_day IS NOT NULL
       AND public.direct_accept_block_reason(p.job_id, p.helper_id) = 'offer_day_changed';
    CONTINUE WHEN NOT FOUND;
    v_n := v_n + 1;
    INSERT INTO public.notifications (user_id, title, message, type, link, job_id)
    VALUES (p_helper, 'The day changed',
            'The day you said yes to for "' || COALESCE(r.title, 'the job') || '" doesn''t work anymore, so you''re not booked. The offer is still yours: look at the new day and tap Accept again.',
            'job_updates', '/jobs?job=' || r.id::text, r.id);
  END LOOP;
  RETURN v_n;
END;
$fn$;
REVOKE ALL ON FUNCTION public.end_accepts_whose_day_changed(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.end_accepts_whose_day_changed(uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.profiles_end_accepts_whose_day_changed()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $fn$
BEGIN
  PERFORM public.end_accepts_whose_day_changed(NEW.user_id);
  RETURN NULL;
EXCEPTION WHEN OTHERS THEN
  -- Stripe's own status write is never lost to this (complete_pending_accepts_on_setup's rule); card-hold-sweep asks again.
  INSERT INTO public.error_logs (severity, message, tags, context)
  VALUES (CASE WHEN COALESCE(NEW.is_seed, false) THEN 'info' ELSE 'error' END, 'a yes for a changed day was not ended',
          jsonb_build_object('source', 'end_accepts_whose_day_changed' || CASE WHEN COALESCE(NEW.is_seed, false) THEN '-seed' ELSE '' END, 'seed', COALESCE(NEW.is_seed, false)),
          jsonb_build_object('helper_id', NEW.user_id, 'err', SQLERRM, 'sqlstate', SQLSTATE));
  RETURN NULL;
END;
$fn$;
REVOKE ALL ON FUNCTION public.profiles_end_accepts_whose_day_changed() FROM PUBLIC, anon, authenticated;
-- Named to run after trg_profiles_complete_pending_accepts, which finishes the ones that still stand.
DROP TRIGGER IF EXISTS trg_profiles_day_changed_accepts ON public.profiles;
CREATE TRIGGER trg_profiles_day_changed_accepts
  AFTER UPDATE OF stripe_account_id, stripe_payouts_enabled, stripe_identity_verified, idv_status ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.profiles_end_accepts_whose_day_changed();

CREATE OR REPLACE FUNCTION public.jobs_open_edit_tells_applicants()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_server boolean := public.is_server_context();
  v_when boolean;
  v_place boolean;
  v_details boolean;
  v_what text;
  v_msg text;
  v_parts text[];
  v_app record;
  v_sent integer := 0;
  v_offered boolean;
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NOT v_server THEN
      NEW.last_edit_notice_at := NULL;
    END IF;
    RETURN NEW;
  END IF;
  -- Server-owned: a client value is never kept.
  IF NOT v_server THEN
    NEW.last_edit_notice_at := OLD.last_edit_notice_at;
  END IF;
  IF v_server THEN
    RETURN NEW;
  END IF;

  IF NEW.category IS DISTINCT FROM OLD.category
     AND EXISTS (SELECT 1 FROM public.applications a WHERE a.job_id = OLD.id) THEN
    RAISE EXCEPTION 'category_locked_after_applications' USING ERRCODE = '42501',
      HINT = 'People have applied to this kind of work, so the category stays. Post a new job for different work.';
  END IF;

  IF NEW.status::text <> 'open' OR OLD.status::text <> 'open' OR NEW.helper_id IS NOT NULL THEN
    RETURN NEW;
  END IF;
  -- An offer going out on one day of an "any day this week" job, or its days coming back, is not the poster's edit.
  IF EXISTS (SELECT 1 FROM public.job_held_date_windows h WHERE h.job_id = OLD.id) THEN
    RETURN NEW;
  END IF;
  -- CHANGED (JOB-137): the date window and the flexible flag are part of "the date and time".
  v_when := NEW.date_needed IS DISTINCT FROM OLD.date_needed OR NEW.start_time IS DISTINCT FROM OLD.start_time
    OR NEW.date_window_end IS DISTINCT FROM OLD.date_window_end
    OR NEW.is_flexible_schedule IS DISTINCT FROM OLD.is_flexible_schedule;
  -- JOB-054 (audit 12-03): a pending direct offer's window never runs past the job's new start cutoff (the same
  -- LEAST restart_direct_offer_clock_on_funding takes; LEAST ignores the NULL cutoff of a job with no date).
  IF v_when AND NEW.direct_offer_status = 'pending' AND NEW.direct_offer_expires_at IS NOT NULL THEN
    NEW.direct_offer_expires_at := LEAST(NEW.direct_offer_expires_at, public.job_offer_cutoff(COALESCE(NEW.date_window_end, NEW.date_needed), NEW.start_time));
  END IF;
  v_place := NEW.location IS DISTINCT FROM OLD.location;
  -- CHANGED (JOB-137): every term a Helpr agrees to by being hired is part of "the details".
  v_details := NEW.title IS DISTINCT FROM OLD.title OR NEW.description IS DISTINCT FROM OLD.description
    OR NEW.estimated_hours IS DISTINCT FROM OLD.estimated_hours
    OR NEW.materials_note IS DISTINCT FROM OLD.materials_note
    OR NEW.special_requirements IS DISTINCT FROM OLD.special_requirements
    OR NEW.require_photo_proof IS DISTINCT FROM OLD.require_photo_proof
    OR NEW.helpers_needed IS DISTINCT FROM OLD.helpers_needed
    OR NEW.requires_w9 IS DISTINCT FROM OLD.requires_w9
    OR NEW.credential_tier IS DISTINCT FROM OLD.credential_tier
    OR NEW.photos IS DISTINCT FROM OLD.photos
    OR NEW.scope_video_url IS DISTINCT FROM OLD.scope_video_url;
  IF NOT (v_when OR v_place OR v_details) THEN
    RETURN NEW;
  END IF;
  -- JPO-18: one notice an hour is for wording. A new day, time or place is always told.
  IF NOT v_when AND NOT v_place
     AND OLD.last_edit_notice_at > now() - interval '1 hour' AND OLD.last_edit_notice_at <= now() THEN
    RETURN NEW;
  END IF;

  v_parts := ARRAY_REMOVE(ARRAY[
    CASE WHEN v_when THEN 'the date and time' END,
    CASE WHEN v_place THEN 'the place' END,
    CASE WHEN v_details THEN 'the details' END
  ], NULL);
  -- "the place", "the date and time and the place", "the date and time, the place and the details".
  v_what := CASE cardinality(v_parts)
    WHEN 1 THEN v_parts[1]
    WHEN 2 THEN v_parts[1] || ' and ' || v_parts[2]
    ELSE v_parts[1] || ', ' || v_parts[2] || ' and ' || v_parts[3]
  END;
  -- JPO-18: the new day and time are in the notice: it is what they need to know.
  IF v_when AND NEW.date_needed IS NOT NULL THEN
    v_what := v_what || '. It''s now '
      || CASE WHEN NEW.date_window_end > NEW.date_needed
              THEN 'any day from ' || to_char(NEW.date_needed, 'Dy, Mon FMDD') || ' to ' || to_char(NEW.date_window_end, 'Dy, Mon FMDD')
              ELSE to_char(NEW.date_needed, 'Dy, Mon FMDD') END
      || CASE WHEN NEW.start_time IS NOT NULL THEN ' at ' || replace(to_char(NEW.start_time, 'FMHH12:MI AM'), ':00 ', ' ') ELSE '' END;
  END IF;
  -- Review F3: suppress_exact_duplicate_notification drops a notice with the same words within 10 minutes, so a day moved
  -- Saturday, Friday, Saturday left "It's now Fri" as the last word, and two new addresses told them once. The clock
  -- time of the change makes each one its own, and the last one sent is the true one. Seconds only when this job already
  -- had a change this minute.
  v_msg := format('The person who posted "%s" changed %s. Check it still works for you.', COALESCE(NEW.title, 'the job'), v_what);
  IF v_when OR v_place THEN
    v_msg := v_msg || ' Changed at ' || to_char(clock_timestamp() AT TIME ZONE 'America/Chicago',
      CASE WHEN date_trunc('minute', OLD.last_edit_notice_at) = date_trunc('minute', now()) THEN 'FMHH12:MI:SS AM' ELSE 'FMHH12:MI AM' END) || '.';
  END IF;

  FOR v_app IN
    SELECT a.helper_id FROM public.applications a
     WHERE a.job_id = OLD.id AND a.status = 'pending' AND a.helper_id IS NOT NULL
       AND NOT public.are_users_blocked(a.helper_id, OLD.customer_id)
  LOOP
    INSERT INTO public.notifications (user_id, job_id, title, message, type, link)
    VALUES (
      v_app.helper_id, OLD.id,
      'A job you applied to changed',
      v_msg,
      'job_updates',
      '/jobs/' || OLD.id::text
    );
    v_sent := v_sent + 1;
  END LOOP;
  -- JOB-054: the Helpr holding a funded direct offer has no application row until they accept
  -- (respond_to_direct_offer inserts it), so the loop above never reached them and they could accept the old
  -- date, time or place. Same notice, same hour.
  v_offered := NEW.direct_offer_status = 'pending' AND NEW.offered_to_helper_id IS NOT NULL
    AND public.job_payment_is_listed(NEW.payment_status)
    AND NOT public.are_users_blocked(NEW.offered_to_helper_id, OLD.customer_id)
    AND NOT EXISTS (SELECT 1 FROM public.applications a
                     WHERE a.job_id = OLD.id AND a.helper_id = NEW.offered_to_helper_id AND a.status = 'pending');
  IF v_offered THEN
    INSERT INTO public.notifications (user_id, job_id, title, message, type, link)
    VALUES (
      NEW.offered_to_helper_id, OLD.id,
      'A job offered to you changed',
      v_msg,
      'job_updates',
      '/jobs/' || OLD.id::text
    );
    v_sent := v_sent + 1;
  END IF;
  -- The hour is used only when someone was told (F4): an applicant who arrives later still hears the next edit.
  IF v_sent > 0 THEN
    NEW.last_edit_notice_at := now();
  END IF;
  RETURN NEW;
END;
$function$
;
REVOKE ALL ON FUNCTION public.jobs_open_edit_tells_applicants() FROM PUBLIC, anon, authenticated;
