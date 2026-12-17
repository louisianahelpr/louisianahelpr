-- Audit lane ftu-03 (12-16): two notices a Helpr gets name the poster and point at a real tab.
--
-- FTU-0334: notify_helper_application_viewed said 'The person who posted "X" viewed your application.' Sibling
--   notices name the person and end with a next step. Now: '<first> viewed your application for "X". Next: you'll
--   hear here if they pick you.' The first name is read the way every other producer reads it
--   (member_display_name, first word), with the same role-neutral fallback when there is none.
-- FTU-0341: offer_series_dates said 'Pick the ones you want from My Jobs.' The tab is Working.
--
-- Both are restated whole from their last definition (notify_helper_application_viewed: 20260923205635 with the
-- 20260925143327 rewrite; offer_series_dates: 20261002192425). Only the notification text and the name lookup
-- change; every check, lock, write and grant is the same. Replay-safe: CREATE OR REPLACE.

CREATE OR REPLACE FUNCTION public.notify_helper_application_viewed()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_job_title text;
  v_poster_first text;
BEGIN
  -- Only fire on the first view (NULL → non-NULL transition)
  IF NEW.poster_viewed_at IS NULL OR OLD.poster_viewed_at IS NOT NULL THEN
    RETURN NEW;
  END IF;

  -- Only notify pending applications (not already decided)
  IF NEW.status <> 'pending' THEN
    RETURN NEW;
  END IF;

  SELECT j.title, NULLIF(split_part(COALESCE(public.member_display_name(pr.full_name, NULL), ''), ' ', 1), '')
    INTO v_job_title, v_poster_first
    FROM public.jobs j
    LEFT JOIN public.profiles pr ON pr.user_id = j.customer_id
   WHERE j.id = NEW.job_id;

  INSERT INTO public.notifications (
    user_id, title, message, type, link, job_id
  ) VALUES (
    NEW.helper_id,
    'Your application was seen',
    COALESCE(v_poster_first, 'The person who posted it') || ' viewed your application for "' || COALESCE(v_job_title, 'a job') || '". Next: you''ll hear here if they pick you.',
    'info',
    '/jobs?highlight=' || NEW.id,
    NEW.job_id
  );

  RETURN NEW;
END;
$$;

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
         j.date_needed, j.series_ended_on, j.status, j.recurring_helper_id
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
  IF p_helper_id IS NULL OR p_helper_id = v_uid THEN
    RAISE EXCEPTION 'not_an_applicant';
  END IF;
  -- Someone who asked for this series and is still waiting on it, or (Q415 (a))
  -- someone this poster has already worked with: a job they posted that this
  -- Helpr completed.
  IF NOT EXISTS (SELECT 1 FROM public.applications a
                  WHERE a.job_id = v_job.id AND a.helper_id = p_helper_id AND a.status = 'pending')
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
                     FOR SHARE);
  IF v_open = 0 THEN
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
