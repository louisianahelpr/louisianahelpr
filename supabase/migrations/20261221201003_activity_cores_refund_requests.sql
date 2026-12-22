-- get_my_activity_cores carries my open refund requests (JOB-468). A Helpr asked for money back has until answer_by, and
-- then our team decides; the ask showed only once the job was opened, so the card, the Jobs tabs and Home said nothing.
-- Two new keys, each row job_id, status, amount_cents, refund_scope, answer_by, only status 'open':
--   'poster_refund_requests' (posted part, whole and posted_lean): the ones I sent;
--   'helpr_refund_requests'  (applied part): the ones waiting on my answer.
-- An open request only ever sits on a live job (refund_request_assert_job_open), which posted_lean already keeps.
--
-- Restates 20261209080010_activity_cores_guarantee_claims.sql (the newest definition). Same signature, so CREATE OR
-- REPLACE; grants restated by role name. Every other key answers exactly as before (PGlite proof:
-- src/test/pglite/activityCoresRefundRequests.pglite.mjs). READ ONLY, no money, still STABLE SECURITY INVOKER:
-- refund_requests keeps its own RLS (the two parties read) and each key is scoped to auth.uid().
-- REPLAY-SAFETY: CREATE OR REPLACE of the existing signature.

CREATE OR REPLACE FUNCTION public.get_my_activity_cores(p_job_columns text[], p_application_columns text[],
                                             p_application_job_columns text[] DEFAULT NULL,
                                             p_parts text[] DEFAULT NULL)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY INVOKER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_job_cols text;
  v_app_cols text;
  v_posted jsonb;
  v_my_apps jsonb;
  v_posted_part boolean := p_parts IS NULL OR 'posted' = ANY (p_parts) OR 'posted_lean' = ANY (p_parts);
  v_applied_part boolean := p_parts IS NULL OR 'applied' = ANY (p_parts);
  -- Q2812: Home's lean posted part. The posted keys, but only the posted jobs Home can act on (see the header).
  v_lean boolean := p_parts IS NOT NULL AND 'posted_lean' = ANY (p_parts);
  v_lean_ids uuid[];
  v_out jsonb := '{}'::jsonb;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_signed_in' USING ERRCODE = '42501';
  END IF;
  IF coalesce(cardinality(p_job_columns), 0) = 0 OR cardinality(p_job_columns) > 200
     OR coalesce(cardinality(p_application_columns), 0) = 0 OR cardinality(p_application_columns) > 200
     OR EXISTS (SELECT 1 FROM unnest(p_job_columns || p_application_columns) c WHERE c IS NULL OR c !~ '^[a-z_][a-z0-9_]*$') THEN
    RAISE EXCEPTION 'bad_columns' USING ERRCODE = '22023';
  END IF;
  -- Q2742 part 2: the applied / offered job keys to keep. NULL = whole rows (an older client); else the same checks.
  IF p_application_job_columns IS NOT NULL AND (
       cardinality(p_application_job_columns) = 0 OR cardinality(p_application_job_columns) > 200
       OR EXISTS (SELECT 1 FROM unnest(p_application_job_columns) c WHERE c IS NULL OR c !~ '^[a-z_][a-z0-9_]*$')) THEN
    RAISE EXCEPTION 'bad_columns' USING ERRCODE = '22023';
  END IF;
  -- Q2706: which parts to compute. NULL = both (every key, as before).
  IF p_parts IS NOT NULL AND (
       cardinality(p_parts) = 0 OR cardinality(p_parts) > 2
       OR EXISTS (SELECT 1 FROM unnest(p_parts) p WHERE p IS NULL OR p NOT IN ('posted', 'applied', 'posted_lean'))
       -- Q2812: the whole posted part and the lean one are one part asked two ways, never both.
       OR ('posted' = ANY (p_parts) AND 'posted_lean' = ANY (p_parts))) THEN
    RAISE EXCEPTION 'bad_parts' USING ERRCODE = '22023';
  END IF;
  SELECT string_agg(format('%I', c), ', ') INTO v_job_cols FROM unnest(p_job_columns) c;
  SELECT string_agg(format('%I', c), ', ') INTO v_app_cols FROM unnest(p_application_columns) c;

  IF v_lean THEN
    -- Q2812: the posted jobs a Home derivation can act on. Every job not completed or cancelled, plus a finished one
    -- that still files under Needs you (postedActivityBucket): a chargeback whatever the status, a failed payment on
    -- a job not cancelled (cardPaymentProblem), or an open back-out notice to me. Read under the caller's own RLS.
    v_lean_ids := ARRAY(
      SELECT j.id FROM public.jobs j
       WHERE j.customer_id = v_uid
         AND (j.status IS NULL OR j.status NOT IN ('completed', 'cancelled')
              OR j.payment_status = 'chargeback'
              OR (j.payment_status = 'failed' AND j.status <> 'cancelled')
              OR j.id IN (SELECT b.job_id FROM public.backout_notices b WHERE b.user_id = v_uid AND b.acknowledged_at IS NULL)
              -- JOB-457: a Helpr Guarantee fix waiting on my answer (postedActivityBucket files it under Needs you).
              OR j.id IN (SELECT g.job_id FROM public.job_guarantee_claims g WHERE g.poster_id = v_uid AND g.status = 'fixed')));
  END IF;

  IF v_posted_part THEN
    EXECUTE format(
      'SELECT coalesce(jsonb_agg(to_jsonb(t) - %L ORDER BY t.%I), %L::jsonb)
         FROM (SELECT %s, row_number() OVER (ORDER BY created_at DESC) AS %I
                 FROM public.jobs WHERE customer_id = $1 AND (NOT $2 OR id = ANY ($3))) t',
      '_lh_ord', '_lh_ord', '[]', v_job_cols, '_lh_ord')
      INTO v_posted USING v_uid, v_lean, v_lean_ids;

    v_out := v_out || jsonb_build_object(
      'posted_jobs', v_posted,
      'poster_applications', (
        SELECT coalesce(jsonb_agg(jsonb_build_object('job_id', a.job_id, 'status', a.status, 'closed_reason', a.closed_reason)), '[]'::jsonb)
          FROM public.applications a
          JOIN public.jobs j ON j.id = a.job_id
         WHERE j.customer_id = v_uid AND (NOT v_lean OR j.id = ANY (v_lean_ids))),
      'offer_targets', (
        SELECT coalesce(jsonb_agg(to_jsonb(o)), '[]'::jsonb) FROM public.get_job_offer_targets() o
         WHERE NOT v_lean OR o.job_id = ANY (v_lean_ids))
    );
    -- JOB-502 (fix queue 12-03 Q3-27): my crews where a hired member waits on MY tap, the move the job page's roster
    -- names (crewPosterStep): Confirm they arrived (claimed, not GPS-verified, not done yet) or Confirm their work.
    -- In progress only, the one status the client asks it for (posterMoveDueWhileInProgress). Read under the caller's
    -- own RLS (group_job_helpers: the job's poster reads its roster).
    v_out := v_out || jsonb_build_object(
      'crew_poster_move_due', (
        SELECT coalesce(jsonb_agg(j.id ORDER BY j.id), '[]'::jsonb)
          FROM public.jobs j
         WHERE j.customer_id = v_uid AND j.is_group_job IS TRUE AND j.status = 'in_progress'
           AND (NOT v_lean OR j.id = ANY (v_lean_ids))
           AND EXISTS (
             SELECT 1 FROM public.group_job_helpers g
              WHERE g.job_id = j.id AND g.status = 'accepted'
                AND ((g.helper_arrived_at IS NOT NULL AND g.poster_confirmed_arrival_at IS NULL
                      AND g.helper_arrival_verified_at IS NULL AND g.helper_completed_at IS NULL)
                     OR (g.helper_completed_at IS NOT NULL AND g.poster_confirmed_completion_at IS NULL))))
    );
    -- JOB-457 (fix queue 12-03 Q3-27): my open Helpr Guarantee requests as the poster, scoped like the posted jobs.
    v_out := v_out || jsonb_build_object(
      'poster_guarantee_claims', (
        SELECT coalesce(jsonb_agg(jsonb_build_object('job_id', g.job_id, 'status', g.status,
                                                     'helpr_answer_by', g.helpr_answer_by, 'poster_answer_by', g.poster_answer_by,
                                                     'fix_date', g.fix_date) ORDER BY g.job_id), '[]'::jsonb)
          FROM public.job_guarantee_claims g
          JOIN public.jobs j ON j.id = g.job_id
         WHERE g.poster_id = v_uid AND j.customer_id = v_uid
           AND g.status IN ('awaiting_helpr', 'fix_scheduled', 'fixed')
           AND (NOT v_lean OR j.id = ANY (v_lean_ids)))
    );
    -- JOB-468: my open refund requests as the poster (waiting on the Helpr's answer), scoped like the posted jobs.
    v_out := v_out || jsonb_build_object(
      'poster_refund_requests', (
        SELECT coalesce(jsonb_agg(jsonb_build_object('job_id', r.job_id, 'status', r.status, 'amount_cents', r.amount_cents,
                                                     'refund_scope', r.refund_scope, 'answer_by', r.answer_by) ORDER BY r.job_id), '[]'::jsonb)
          FROM public.refund_requests r
          JOIN public.jobs j ON j.id = r.job_id
         WHERE r.requester_id = v_uid AND j.customer_id = v_uid AND r.status = 'open'
           AND (NOT v_lean OR j.id = ANY (v_lean_ids)))
    );
    -- Q2812: says the posted keys are the lean set (the client keeps it apart from the whole list).
    IF v_lean THEN
      v_out := v_out || jsonb_build_object('posted_lean', true);
    END IF;
  END IF;

  IF v_applied_part THEN
    EXECUTE format(
      'SELECT coalesce(jsonb_agg(to_jsonb(t) - %L ORDER BY t.%I), %L::jsonb)
         FROM (SELECT %s, row_number() OVER (ORDER BY created_at DESC) AS %I
                 FROM public.applications WHERE helper_id = $1) t',
      '_lh_ord', '_lh_ord', '[]', v_app_cols, '_lh_ord')
      INTO v_my_apps USING v_uid;

    v_out := v_out || jsonb_build_object(
      'my_applications', v_my_apps,
      'application_jobs', (
        SELECT coalesce(jsonb_agg(CASE WHEN p_application_job_columns IS NULL THEN to_jsonb(j) ELSE (
                   SELECT coalesce(jsonb_object_agg(e.key, e.value), '{}'::jsonb) FROM jsonb_each(to_jsonb(j)) e
                    WHERE e.key = ANY (p_application_job_columns)) END), '[]'::jsonb)
          FROM public.get_jobs_for_my_applications() j),
      'direct_offers', (
        SELECT coalesce(jsonb_agg(CASE WHEN p_application_job_columns IS NULL THEN to_jsonb(d) ELSE (
                   SELECT coalesce(jsonb_object_agg(e.key, e.value), '{}'::jsonb) FROM jsonb_each(to_jsonb(d)) e
                    WHERE e.key = ANY (p_application_job_columns)) END), '[]'::jsonb)
          FROM public.get_my_pending_direct_offers() d),
      'violations', (
        SELECT coalesce(jsonb_agg(jsonb_build_object('job_id', v.job_id)), '[]'::jsonb)
          FROM public.user_violations v
         WHERE v.user_id = v_uid AND v.violation_type = 'job_denial'),
      'reviews', (
        SELECT coalesce(jsonb_agg(jsonb_build_object('job_id', r.job_id)), '[]'::jsonb)
          FROM public.reviews r
         WHERE r.reviewer_id = v_uid),
      -- JOB-457 (fix queue 12-03 Q3-27): my open Helpr Guarantee requests as the Helpr.
      'helpr_guarantee_claims', (
        SELECT coalesce(jsonb_agg(jsonb_build_object('job_id', g.job_id, 'status', g.status,
                                                     'helpr_answer_by', g.helpr_answer_by, 'poster_answer_by', g.poster_answer_by,
                                                     'fix_date', g.fix_date) ORDER BY g.job_id), '[]'::jsonb)
          FROM public.job_guarantee_claims g
         WHERE g.helper_id = v_uid AND g.status IN ('awaiting_helpr', 'fix_scheduled', 'fixed')),
      -- JOB-468: open refund requests waiting on my answer as the Helpr.
      'helpr_refund_requests', (
        SELECT coalesce(jsonb_agg(jsonb_build_object('job_id', r.job_id, 'status', r.status, 'amount_cents', r.amount_cents,
                                                     'refund_scope', r.refund_scope, 'answer_by', r.answer_by) ORDER BY r.job_id), '[]'::jsonb)
          FROM public.refund_requests r
         WHERE r.responder_id = v_uid AND r.status = 'open')
    );
  END IF;

  -- Q2706: scoped to the asked parts' job ids (both parts: the same union as before).
  RETURN v_out || jsonb_build_object(
    -- Owner bug 11-03: the OPEN set continue days of my jobs (the ones I posted, the ones I applied to), so Activity
    -- dates a continuing job by its next day. The client's read word for word (status 'set', closed_at null), scoped
    -- to the job ids this payload carries, so an admin (who may read every open day, 20261103212624) gets only theirs.
    'open_continue_days', (
      SELECT coalesce(jsonb_agg(jsonb_build_object('job_id', d.job_id, 'status', d.status, 'new_date', d.new_date,
                                                   'new_start_time', d.new_start_time)), '[]'::jsonb)
        FROM public.job_continue_days d
       WHERE d.status = 'set' AND d.closed_at IS NULL
         AND d.job_id IN (SELECT j.id FROM public.jobs j WHERE v_posted_part AND j.customer_id = v_uid AND (NOT v_lean OR j.id = ANY (v_lean_ids))
                          UNION SELECT a.job_id FROM public.applications a WHERE v_applied_part AND a.helper_id = v_uid)),
    -- 20261106054856: the ACTIVE (proposed or set) continue days of the same jobs, for Home and the to-do list
    -- (useContinueDays read job_continue_days on its own on every signed-in load). The client's read word for word
    -- (fetchContinueDays: status in proposed/set), scoped to EXACTLY the job ids open_continue_days uses. 'proposer'
    -- is worked out here ('poster' when proposed_by is the job's poster, else 'helpr', as withProposer does), so no
    -- poster id is returned; the jobs row is read under the caller's own RLS (INVOKER), as the client's embed was.
    'active_continue_days', (
      SELECT coalesce(jsonb_agg(jsonb_build_object('id', d.id, 'job_id', d.job_id, 'proposed_by', d.proposed_by,
                                                   'new_date', d.new_date, 'new_start_time', d.new_start_time,
                                                   'note', d.note, 'status', d.status,
                                                   'helper_confirmed_at', d.helper_confirmed_at,
                                                   'proposer', CASE WHEN d.proposed_by IS NOT NULL AND j.customer_id IS NOT NULL
                                                                     AND d.proposed_by = j.customer_id THEN 'poster' ELSE 'helpr' END)), '[]'::jsonb)
        FROM public.job_continue_days d
        LEFT JOIN public.jobs j ON j.id = d.job_id
       WHERE d.status IN ('proposed', 'set')
         AND d.job_id IN (SELECT j2.id FROM public.jobs j2 WHERE v_posted_part AND j2.customer_id = v_uid AND (NOT v_lean OR j2.id = ANY (v_lean_ids))
                          UNION SELECT a.job_id FROM public.applications a WHERE v_applied_part AND a.helper_id = v_uid))
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.get_my_activity_cores(text[], text[], text[], text[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_my_activity_cores(text[], text[], text[], text[]) TO authenticated, service_role;
