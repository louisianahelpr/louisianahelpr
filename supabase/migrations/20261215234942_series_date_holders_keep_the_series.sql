-- JOB-501 and the accept half of JOB-500 (audit 12-03): a series Helpr who holds dates keeps the series.
--
-- An applicant offered dates while a split-days series parent was open could claim them (series_visit_holds). Once
-- the poster's first hire accepted, the parent went 'accepted' and:
--   * get_jobs_for_my_applications listed a job only to its poster, its helper_id, its crew or while open, so the
--     series dropped out of the date holder's Working list and /jobs/<parent> resolved to nothing;
--   * complete_job_accept rejected every other pending application, so notify_on_application told the date holder
--     "not selected" while they still held dates, and the poster's "Offer the open dates" panel (which lists the
--     parent's PENDING applicants) had nobody left, forever (JOB-500).
--
-- Now:
--   1. get_jobs_for_my_applications also lists the parent to a caller who holds a future date of it or has a date
--      offer on it, with the address masked exactly as for any applicant (user_may_see_job_address).
--   2. complete_job_accept on a series parent whose days may be split (series_split_ok) keeps the other applicants
--      pending and tells them "The first visit is filled. You may still be offered other dates."; on any other job it
--      still turns them down, except a Helpr who holds a future date or has a date offer on that series.
--
-- Not here (JOB-500's other half, left open): listing past Helprs (Q415(a)) in the panel, and owner Q8 answer A
-- (list a series with open dates in Browse again).
--
-- Both bodies are restated from the LIVE definitions (pg_get_functiondef read 2026-12-15, identical to
-- 20261021061341 and 20261208035957). REPLAY-SAFETY: CREATE OR REPLACE; series_visit_holds and series_date_offers
-- exist since 20260927012806.

CREATE OR REPLACE FUNCTION public.complete_job_accept(p_job_id uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $fn$
DECLARE
  v_job  record;
  v_name text;
  v_done boolean;
  v_split boolean;
BEGIN
  -- Q1187: this UPDATE is the accept, so jobs_award_gate lets it confirm the
  -- job (app.accept_rpc). On for this one statement only: cleared before
  -- anything else runs, so no other write in the transaction inherits it.
  PERFORM set_config('app.accept_rpc', '1', true);
  UPDATE public.jobs
     SET helper_confirmed_at = now(),
         response_deadline = NULL
   WHERE id = p_job_id
     AND status = 'accepted'
     AND helper_id IS NOT NULL
     AND helper_confirmed_at IS NULL
     AND (response_deadline IS NULL OR response_deadline > now())
     -- the server path (the profiles trigger) skips enforce_job_funded_before_award
     AND public.job_payment_is_funded(payment_status::text)
  RETURNING id, helper_id, customer_id, title, series_split_ok, is_recurring, parent_job_id INTO v_job;
  -- FOUND before the PERFORM below, which would reset it.
  v_done := FOUND;
  PERFORM set_config('app.accept_rpc', '0', true);
  IF NOT v_done THEN
    RETURN false;
  END IF;

  -- The other applicants learn the spot is taken (reject_other_applications_on_accept's rule).
  -- JOB-500 / JOB-501 (audit 12-03): on a series parent whose days may be split (series_split_ok), the first hire
  -- takes the first visit, not the series. The other applicants stay pending, so the poster can still offer them the
  -- open dates, and a Helpr who already holds dates or has an offer keeps them; each is told the first visit is
  -- filled instead of "not selected". Any other job: unchanged.
  v_split := COALESCE(v_job.series_split_ok, false) AND COALESCE(v_job.is_recurring, false) AND v_job.parent_job_id IS NULL;
  IF v_split THEN
    INSERT INTO public.notifications (user_id, title, message, type, link, job_id)
    SELECT a.helper_id, 'First visit filled',
           'The first visit of "' || COALESCE(v_job.title, 'the job') || '" is filled. You may still be offered other dates.',
           -- Their Working list: the parent opens for them once they hold a date or have an offer (below).
           'job_updates', '/jobs', p_job_id
      FROM public.applications a
     WHERE a.job_id = p_job_id
       AND a.helper_id IS DISTINCT FROM v_job.helper_id
       AND a.status = 'pending';
  ELSE
    UPDATE public.applications
       SET status = 'rejected', updated_at = now()
     WHERE job_id = p_job_id
       AND helper_id IS DISTINCT FROM v_job.helper_id
       AND status = 'pending'
       -- JOB-501: a Helpr who holds a future date of this series, or has a date offer on it, is never turned down.
       AND NOT EXISTS (SELECT 1 FROM public.series_visit_holds h
                        WHERE h.parent_job_id = p_job_id AND h.helper_id = applications.helper_id AND h.visit_date >= (now() AT TIME ZONE 'America/Chicago')::date)
       AND NOT EXISTS (SELECT 1 FROM public.series_date_offers o
                        WHERE o.parent_job_id = p_job_id AND o.helper_id = applications.helper_id);
  END IF;

  IF v_job.customer_id IS NOT NULL THEN
    SELECT public.member_display_name(p.full_name, 'Your Helpr') INTO v_name
      FROM public.profiles p WHERE p.user_id = v_job.helper_id;
    v_name := COALESCE(v_name, 'Your Helpr');
    INSERT INTO public.notifications (user_id, title, message, type, link, job_id)
    VALUES (
      v_job.customer_id,
      v_name || ' accepted your offer',
      v_name || ' accepted "' || COALESCE(v_job.title, 'your job') || '". You''re all set.',
      'job_updates',
      '/posts?job=' || p_job_id::text,
      p_job_id
    );
  END IF;
  RETURN true;
END;
$fn$;
REVOKE ALL ON FUNCTION public.complete_job_accept(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.complete_job_accept(uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.get_jobs_for_my_applications()
 RETURNS SETOF jobs
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_uid uuid := auth.uid();
BEGIN
  IF v_uid IS NULL THEN
    RETURN;
  END IF;

  RETURN QUERY
  SELECT rec.*
  FROM public.jobs j
  CROSS JOIN LATERAL (
    SELECT public.user_may_see_job_address(j.id, v_uid) AS ok
  ) e
  -- Function-scan lateral, NOT a scalar sub-select: evaluated once per row.
  CROSS JOIN LATERAL jsonb_populate_record(
           NULL::public.jobs,
           to_jsonb(j) || jsonb_build_object(
             'location',
             CASE WHEN e.ok THEN j.location ELSE public.mask_job_location(j.location) END,
             'latitude',
             CASE WHEN e.ok THEN j.latitude ELSE ROUND(j.latitude, 2) END,
             'longitude',
             CASE WHEN e.ok THEN j.longitude ELSE ROUND(j.longitude, 2) END,
             -- Offer privacy (20260915045110): the offeree is the poster's and
             -- the offeree's business only.
             'offered_to_helper_id',
             CASE WHEN j.customer_id = v_uid OR j.offered_to_helper_id = v_uid
                  THEN j.offered_to_helper_id ELSE NULL END
           )
           -- CHANGED (JOB-154): an applicant who may not see the address yet (not the poster, not a Helpr who accepted)
           -- reads a street, phone or email typed into the job's text masked, as on Browse.
           || CASE WHEN e.ok OR j.customer_id = v_uid THEN '{}'::jsonb
              ELSE jsonb_build_object(
                'title', public.mask_guest_contact(j.title),
                'description', public.mask_guest_contact(j.description),
                'special_requirements', public.mask_guest_contact(j.special_requirements),
                'materials_note', public.mask_guest_contact(j.materials_note)
              ) END
           -- Q2742: an applicant who is not a party to the job (not its poster, its hired Helpr or a crew member who
           -- may see its address) gets none of its payment, moderation, dispute or proof columns. jobs RLS shows that
           -- applicant no row at all; this definer is the only door, and it opened every column.
           || CASE WHEN e.ok OR j.customer_id = v_uid OR j.helper_id = v_uid THEN '{}'::jsonb
              ELSE jsonb_build_object(
                'stripe_session_id', NULL,
                'stripe_payment_intent_id', NULL,
                'chargeback_evidence_due_by', NULL,
                'client_request_id', NULL,
                'flag_reasons', '[]'::jsonb,
                'removal_reason', NULL,
                'removed_by', NULL,
                'dispute_reason', NULL,
                'dispute_evidence_urls', '[]'::jsonb,
                'dispute_helper_response', NULL,
                'cancellation_reason', NULL,
                'revision_note', NULL,
                'proof_before_urls', '[]'::jsonb,
                'proof_after_urls', '[]'::jsonb,
                -- lh-authz-rls (lead 11-05): a crew's re-listed spot shows a non-party an ACCEPTED job, so its
                -- dispute, payout, cancellation and arrival state stays the parties' too.
                'disputed_by', NULL,
                'dispute_status', NULL,
                'has_active_dispute', false,
                'dispute_resolved_at', NULL,
                'disputed_at', NULL,
                'payout_scheduled_at', NULL,
                'cancellation_fee_status', NULL,
                'cancelled_by', NULL,
                'helper_arrival_near_miss_ft', NULL,
                'helper_arrival_near_miss_at', NULL
              ) END
         ) AS rec
  WHERE EXISTS (
          SELECT 1 FROM public.applications a
          WHERE a.job_id = j.id AND a.helper_id = v_uid
        )
    AND (
          j.customer_id = v_uid
          OR j.helper_id = v_uid
          OR j.status = 'open'
          -- Q1409: a pending applicant to a booked crew's re-listed spot.
          OR (j.status = 'accepted' AND j.is_group_job IS TRUE AND public.crew_spots_open(j.id) > 0)
          -- A group roster member who is not the lead. NULL-safe as above.
          OR EXISTS (
               SELECT 1 FROM public.group_job_helpers g
               WHERE g.job_id = j.id AND g.helper_id = v_uid
             )
          -- JOB-501 (audit 12-03): a series Helpr who holds a future date, or has a date offer, keeps the series after
          -- the parent is booked by someone else (the address stays masked: user_may_see_job_address decides).
          OR EXISTS (
               SELECT 1 FROM public.series_visit_holds h
               WHERE h.parent_job_id = j.id AND h.helper_id = v_uid AND h.visit_date >= (now() AT TIME ZONE 'America/Chicago')::date
             )
          OR EXISTS (
               SELECT 1 FROM public.series_date_offers o
               WHERE o.parent_job_id = j.id AND o.helper_id = v_uid
             )
        );
END;
$function$;
REVOKE ALL ON FUNCTION public.get_jobs_for_my_applications() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_jobs_for_my_applications() TO authenticated, service_role;

