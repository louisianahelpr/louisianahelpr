-- JOB-160 (Jobs deep audit 12-03): get_jobs_for_my_applications gave a pending applicant the poster's own payment
-- details. For a non-party it already nulled the Stripe ids, dispute, proof and cancellation columns (Q2742,
-- 20261105102419), but still returned customer_fee_amount, platform_fee_amount, platform_fee_percent,
-- protection_fee, sales_tax_amount, commission_tax_amount, onboarding_fee_amount, cancellation_fee,
-- late_cancellation, tax_kind and requires_w9: the poster's fee, tax and W-9 facts, readable by any applicant with a
-- direct RPC call. None of them is in open_jobs_browse either, so a non-party now reads them as on Browse: absent
-- (NULL; requires_w9, NOT NULL, false). The poster, the hired Helpr and a crew member who may see the address still
-- read every column.
--
-- get_jobs_for_my_applications is restated VERBATIM from its newest definition
-- (20261215234942_series_date_holders_keep_the_series.sql, JOB-501; before it 20261208035957) with only the JOB-160 object added (marked
-- CHANGED). Replay-safe: CREATE OR REPLACE; grants restated.
-- Proof: src/test/pglite/job160ApplicantNoPosterFees.pglite.mjs.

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
              )
              -- CHANGED (JOB-160): the poster's own payment and tax amounts are the parties' too. A pending applicant
              -- read the poster's fee, tax, protection and cancellation figures with a direct RPC call (the app
              -- discards them).
              || jsonb_build_object(
                'customer_fee_amount', NULL,
                'platform_fee_amount', NULL,
                'platform_fee_percent', NULL,
                'protection_fee', NULL,
                'sales_tax_amount', NULL,
                'commission_tax_amount', NULL,
                'onboarding_fee_amount', NULL,
                'cancellation_fee', NULL,
                'late_cancellation', NULL,
                'tax_kind', NULL,
                'requires_w9', false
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
