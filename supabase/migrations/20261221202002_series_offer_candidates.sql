-- JOB-500 (High), JOB-520 (Medium), audit 2026-12: who a poster can offer a series' open dates to, and when.
--
-- JOB-500: the Visit dates panel listed only PENDING applicants. The first hire closes the series in Browse and turns
-- the others down (except on a split series, 20261215234942), so the list was empty from then on and a date a Helpr
-- gave up had no way to get a new one. NEW series_offer_candidates(p_job_id): the poster's own list of everyone
-- offer_series_dates would accept: applicants to this series who did not withdraw, and Helprs who finished a job for
-- this poster (Q415 (a)). Never the first Helpr, someone blocked either way, or a restricted account.
--
-- JOB-520: before anyone was hired, "Offer dates" sat beside the normal hire and gave away every later visit but not
-- the first; on a one-Helpr series it split the visits against the poster's choice. offer_series_dates now refuses
-- 'series_not_hired_yet' and, on a one-Helpr series, offers only dates its Helpr gave up ('series_one_helpr').
-- Restated from its newest definition, 20261217120000; everything else in it is unchanged.
--
-- Replay-safe. Proof: src/test/pglite/seriesOfferCandidates.pglite.mjs.

CREATE OR REPLACE FUNCTION public.series_offer_candidates(p_job_id uuid)
RETURNS TABLE (helper_id uuid, applied boolean, waiting boolean)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $fn$
DECLARE
  v_uid uuid := auth.uid();
  v_customer uuid;
  v_first uuid;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated';
  END IF;
  SELECT j.customer_id, CASE WHEN j.helper_id = j.recurring_helper_id THEN j.recurring_helper_id END
    INTO v_customer, v_first
    FROM public.jobs j
   WHERE j.id = p_job_id AND j.recurrence_days IS NOT NULL AND j.parent_job_id IS NULL;
  -- One answer for "not yours" and "no such series", so an id cannot be probed.
  IF v_customer IS DISTINCT FROM v_uid THEN
    RAISE EXCEPTION 'not_authorized';
  END IF;

  RETURN QUERY
  WITH people AS (
    SELECT a.helper_id AS person, true AS applied, bool_or(a.status = 'pending') AS waiting, max(a.created_at) AS seen
      FROM public.applications a
     WHERE a.job_id = p_job_id AND a.status <> 'withdrawn'
     GROUP BY a.helper_id
    UNION ALL
    SELECT w.helper_id, false, false, max(w.updated_at)
      FROM public.jobs w
     WHERE w.customer_id = v_uid AND w.status::text = 'completed' AND w.helper_id IS NOT NULL
     GROUP BY w.helper_id
  )
  SELECT p.person, bool_or(p.applied), bool_or(p.waiting)
    FROM people p
    JOIN public.profiles pr ON pr.user_id = p.person
   WHERE p.person IS DISTINCT FROM v_uid
     AND p.person IS DISTINCT FROM v_first
     AND NOT public.are_users_blocked(v_uid, p.person)
     AND NOT (COALESCE(pr.ban_status, 'active') IN ('banned', 'temp_banned', 'permanently_banned')
              AND (pr.ban_status <> 'temp_banned' OR pr.auto_suspended_until IS NULL OR pr.auto_suspended_until > now()))
   GROUP BY p.person
   ORDER BY bool_or(p.waiting) DESC, bool_or(p.applied) DESC, max(p.seen) DESC
   LIMIT 50;
END;
$fn$;

REVOKE ALL ON FUNCTION public.series_offer_candidates(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.series_offer_candidates(uuid) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.offer_series_dates(p_job_id uuid, p_helper_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $fn$
DECLARE
  v_uid uuid := auth.uid();
  v_job record;
  v_today date := (now() AT TIME ZONE 'America/Chicago')::date;
  v_open int;
  v_poster_first text;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated';
  END IF;
  IF public.is_caller_banned() THEN
    RAISE EXCEPTION 'account_restricted' USING ERRCODE = '42501';
  END IF;

  SELECT j.id, j.title, j.customer_id, j.recurrence_days, j.recurrence_weeks, j.parent_job_id,
         j.date_needed, j.series_ended_on, j.status, j.recurring_helper_id, j.series_split_ok
    INTO v_job
    FROM public.jobs j
   WHERE j.id = p_job_id
   FOR UPDATE;

  IF v_job.id IS NULL THEN
    RAISE EXCEPTION 'job_not_found';
  END IF;
  IF v_uid IS DISTINCT FROM v_job.customer_id THEN
    RAISE EXCEPTION 'not_authorized';
  END IF;
  IF v_job.recurrence_days IS NULL OR v_job.parent_job_id IS NOT NULL THEN
    RAISE EXCEPTION 'not_a_series';
  END IF;
  IF v_job.status::text = 'cancelled' OR v_job.series_ended_on IS NOT NULL THEN
    RAISE EXCEPTION 'series_ended';
  END IF;
  -- JOB-520: the first hire takes the first visit (and, on a one-Helpr series, every visit). Offering dates before it
  -- handed someone every later visit and left the first one with nobody.
  IF v_job.recurring_helper_id IS NULL THEN
    RAISE EXCEPTION 'series_not_hired_yet';
  END IF;
  IF p_helper_id IS NULL OR p_helper_id = v_uid THEN
    RAISE EXCEPTION 'not_an_applicant';
  END IF;
  -- Someone who applied to this series and did not withdraw (JOB-500: an applicant turned down at the first hire can
  -- still be offered a date that opens later), or (Q415 (a))
  -- someone this poster has already worked with: a job they posted that this
  -- Helpr completed.
  IF NOT EXISTS (SELECT 1 FROM public.applications a
                  WHERE a.job_id = v_job.id AND a.helper_id = p_helper_id AND a.status <> 'withdrawn')
     AND NOT EXISTS (SELECT 1 FROM public.jobs w
                      WHERE w.customer_id = v_uid AND w.helper_id = p_helper_id
                        AND w.status::text = 'completed'
                      FOR SHARE) THEN
    RAISE EXCEPTION 'not_an_applicant';
  END IF;
  IF public.are_users_blocked(v_uid, p_helper_id) THEN
    RAISE EXCEPTION 'series_blocked';
  END IF;
  IF EXISTS (SELECT 1 FROM public.profiles p
              WHERE p.user_id = p_helper_id
                AND p.ban_status IN ('banned', 'temp_banned', 'permanently_banned')
                AND (p.ban_status <> 'temp_banned' OR p.auto_suspended_until IS NULL OR p.auto_suspended_until > now())) THEN
    RAISE EXCEPTION 'helper_unavailable';
  END IF;

  SELECT count(*) INTO v_open
    FROM public.series_visit_dates(v_job.date_needed, v_job.recurrence_days, v_job.recurrence_weeks) AS d
   WHERE d > v_job.date_needed AND d > v_today
     AND NOT EXISTS (SELECT 1 FROM public.series_visit_holds h WHERE h.parent_job_id = v_job.id AND h.visit_date = d)
     AND NOT EXISTS (SELECT 1 FROM public.jobs c WHERE c.parent_job_id = v_job.id AND c.date_needed = d
                       AND NOT (c.status::text = 'open' AND c.helper_id IS NULL)
                     FOR SHARE)
     -- JOB-520: a series posted as "One Helpr for every visit" offers only a date its Helpr gave up (a recorded
     -- release, or a booked visit that lost its Helpr), never one that would split it against the poster's choice.
     AND (COALESCE(v_job.series_split_ok, false)
          OR EXISTS (SELECT 1 FROM public.recurring_visit_releases r
                      WHERE r.parent_job_id = v_job.id AND r.visit_date = d)
          OR EXISTS (SELECT 1 FROM public.jobs c WHERE c.parent_job_id = v_job.id AND c.date_needed = d
                       AND c.status::text = 'open' AND c.helper_id IS NULL));
  IF v_open = 0 THEN
    IF NOT COALESCE(v_job.series_split_ok, false) THEN
      RAISE EXCEPTION 'series_one_helpr';
    END IF;
    RAISE EXCEPTION 'nothing_to_offer';
  END IF;

  INSERT INTO public.series_date_offers (parent_job_id, helper_id)
  VALUES (v_job.id, p_helper_id)
  ON CONFLICT (parent_job_id, helper_id) DO UPDATE SET offered_at = now();

  SELECT NULLIF(split_part(COALESCE(public.member_display_name(pr.full_name, NULL), ''), ' ', 1), '')
    INTO v_poster_first
    FROM public.profiles pr
   WHERE pr.user_id = v_job.customer_id;

  -- FTU-0341: name the poster, and point at the tab that exists (Working), not "My Jobs".
  INSERT INTO public.notifications (user_id, job_id, title, message, type, link)
  VALUES (p_helper_id, v_job.id, 'Visit dates offered to you',
          format('%s offered you %s open visit date%s on "%s". Next: pick the ones you want on the job''s card in Working.',
                 COALESCE(v_poster_first, 'The person who posted it'), v_open, CASE WHEN v_open = 1 THEN '' ELSE 's' END,
                 COALESCE(v_job.title, 'a recurring job')),
          'job_updates', '/jobs?job=' || v_job.id::text);

  RETURN jsonb_build_object('offered_to', p_helper_id, 'open_dates', v_open);
END;
$fn$;

REVOKE ALL ON FUNCTION public.offer_series_dates(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.offer_series_dates(uuid, uuid) TO authenticated, service_role;
