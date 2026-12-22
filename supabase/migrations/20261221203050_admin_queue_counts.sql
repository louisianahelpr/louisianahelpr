-- JOB-583: every admin queue's open count in one read.
--
-- The admin's left nav ran more than 20 queries on every page to put a number on each queue. This answers all of them
-- at once. Each count is the one its own screen shows: the same source, test subjects left out (owner 2026-11-04).
-- 'payouts' is new: money held for a person to look at (admin_payouts_held_for_review + admin_job_payout_holds). It
-- "won't pay itself", and nothing outside the Payouts screen said so. 'jobs' is admin_flagged_job_count (JOB-582). 'shops'
-- counts refunds and payouts that need a person, by the rule in src/components/admin/shopsQueueNeeds.ts (SHO-515).
--
-- A count that cannot be read is null, never 0: the nav shows "unknown", and the others still answer.
-- Read only. Admins only. Safe to run again.

CREATE OR REPLACE FUNCTION public.admin_queue_counts()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $fn$
DECLARE
  v_uid uuid := auth.uid();
  v_out jsonb := '{}'::jsonb;
  v_part record;
  v_n integer;
  v_ids uuid[];
  v_found uuid[];
  v_test uuid[] := '{}'::uuid[];
BEGIN
  IF v_uid IS NULL OR NOT COALESCE(public.has_role(v_uid, 'admin'::public.app_role), false) THEN
    RAISE EXCEPTION 'admin_only' USING ERRCODE = '42501';
  END IF;

  -- Reported things that are test data themselves (a test listing, shop, question): the Reports screen drops them. A
  -- lookup that fails leaves its reports counted, as the screen does.
  FOR v_part IN
    SELECT * FROM (VALUES
      (ARRAY['declutter_item'], 'declutter_admin_reported_items', 'SELECT array_agg(x.item_id) FROM public.declutter_admin_reported_items($1) AS x WHERE x.is_seed'),
      (ARRAY['declutter_wanted'], 'declutter_admin_reported_wanted', 'SELECT array_agg(x.wanted_id) FROM public.declutter_admin_reported_wanted($1) AS x WHERE x.is_seed'),
      (ARRAY['declutter_question', 'declutter_answer'], 'declutter_admin_reported_questions', 'SELECT array_agg(x.question_id) FROM public.declutter_admin_reported_questions($1) AS x WHERE x.is_seed'),
      (ARRAY['declutter_review'], 'declutter_admin_reported_reviews', 'SELECT array_agg(x.review_id) FROM public.declutter_admin_reported_reviews($1) AS x WHERE x.is_seed'),
      (ARRAY['shop_review'], 'shops_admin_reported_reviews', 'SELECT array_agg(x.review_id) FROM public.shops_admin_reported_reviews($1) AS x WHERE x.is_seed'),
      (ARRAY['shop', 'shop_item', 'shop_talk_message'], 'shops_admin_reported', 'SELECT array_agg(x.reported_id) FROM public.shops_admin_reported($1) AS x WHERE x.is_seed')
    ) AS t(kinds, fn, sql)
  LOOP
    SELECT array_agg(DISTINCT r.reported_id) INTO v_ids
      FROM public.reports r
     WHERE r.reported_type = ANY (v_part.kinds) AND r.status IN ('pending', 'new', 'investigating');
    CONTINUE WHEN v_ids IS NULL;
    BEGIN
      EXECUTE v_part.sql INTO v_found USING v_ids;
      v_test := v_test || COALESCE(v_found, '{}'::uuid[]);
    EXCEPTION WHEN OTHERS THEN
      RAISE WARNING 'admin_queue_counts: % could not be read: %', v_part.fn, SQLERRM;
    END;
  END LOOP;

  FOR v_part IN
    SELECT * FROM (VALUES
      -- Stuck jobs: the stalled list plus jobs still waiting past the approval deadline.
      ('stalled', $q$
        SELECT count(*) FROM (
          SELECT s.customer_id, s.helper_id FROM public.admin_stalled_job_queue(false) s
          UNION ALL
          SELECT a.customer_id, a.helper_id FROM public.admin_approval_escalation_queue(false) a WHERE a.still_waiting
        ) q WHERE NOT public.is_test_subject(q.customer_id) AND NOT public.is_test_subject(q.helper_id) $q$),
      ('banreview', $q$
        SELECT count(DISTINCT v.user_id) FROM public.user_violations v
         WHERE v.action_taken = 'pending_ban_review' AND NOT public.is_test_subject(v.user_id) $q$),
      ('credentials', $q$
        SELECT count(*) FROM public.get_pending_credentials() c WHERE NOT public.is_test_subject(c.user_id) $q$),
      ('exceptions', $q$
        SELECT count(*) FROM public.verification_exceptions e
         WHERE e.status = 'open' AND NOT public.is_test_subject(e.user_id) $q$),
      ('fraud', $q$
        SELECT (SELECT count(*) FROM public.fraud_flags f
                 WHERE f.resolved = false AND f.user_id IS NOT NULL AND NOT public.is_test_subject(f.user_id))
             + (SELECT count(*) FROM public.admin_ban_settlement_reviews() b
                 WHERE b.user_id IS NOT NULL AND NOT public.is_test_subject(b.user_id))
             + (SELECT count(*) FROM public.ban_evasion_matches m
                 WHERE m.matched_on IN ('name', 'phone', 'phone_near', 'identity_near')
                   AND m.auto_banned = false AND m.resolved = false
                   AND m.user_id IS NOT NULL AND NOT public.is_test_subject(m.user_id)) $q$),
      ('idvreview', $q$
        SELECT count(*) FROM public.profiles p
         WHERE p.idv_status = 'manual_review' AND p.is_seed IS NOT TRUE $q$),
      -- Open disputes plus decided ones whose money has not moved yet, once per job.
      ('disputes', $q$
        SELECT count(*) FROM public.jobs j
         WHERE j.is_seed IS NOT TRUE
           AND (j.status = 'disputed'
                OR EXISTS (SELECT 1 FROM public.disputes d
                            WHERE d.job_id = j.id AND d.status = 'decided'
                              AND d.execution_status IS DISTINCT FROM 'executed')) $q$),
      ('support', $q$
        SELECT count(*) FROM public.admin_support_queue('pending') t
         WHERE t.reporter_id IS NULL OR NOT public.is_test_subject(t.reporter_id) $q$),
      -- Every open report that is about, or from, real people and carries no test-run marker.
      ('reports', $q$
        SELECT count(*)
          FROM public.reports r
          LEFT JOIN public.applications a ON r.reported_type = 'application' AND a.id = r.reported_id
          LEFT JOIN public.reviews rv ON r.reported_type = 'review' AND rv.id = r.reported_id
          LEFT JOIN public.messages m ON r.reported_type = 'message' AND m.id = r.reported_id
          LEFT JOIN public.rental_listings h ON r.reported_type = 'home_listing' AND h.id = r.reported_id
          LEFT JOIN public.jobs j ON j.id = CASE WHEN r.reported_type = 'job' THEN r.reported_id
                                                 ELSE COALESCE(a.job_id, rv.job_id, m.job_id) END
         WHERE r.reported_type <> 'support'
           AND r.status IN ('pending', 'new', 'investigating')
           AND NOT (r.reported_id = ANY ($1))
           AND j.is_seed IS NOT TRUE
           AND concat_ws(' ', r.reason, r.description) !~ '\mSEED audit fixture\M|\mE2E[-[:space:]]'
           AND NOT EXISTS (
             SELECT 1 FROM unnest(ARRAY[r.reporter_id, r.reported_id, a.helper_id, rv.reviewer_id, m.sender_id, h.owner_id]) AS u(id)
              WHERE public.is_test_subject(u.id)) $q$),
      ('payouts', $q$
        SELECT (SELECT count(*) FROM jsonb_array_elements(COALESCE(public.admin_payouts_held_for_review(), '[]'::jsonb)) x
                 WHERE NOT public.is_test_subject((x ->> 'payee_id')::uuid))
             + (SELECT count(*) FROM public.admin_job_payout_holds() h WHERE NOT h.is_seed) $q$),
      ('jobs', $q$ SELECT public.admin_flagged_job_count() $q$),
      ('declutter_problems', $q$ SELECT count(*) FROM public.declutter_admin_open_problems(false, false) $q$),
      ('declutter_flagged', $q$
        SELECT count(*) FROM public.declutter_admin_flagged_sales(false) s WHERE s.problem_open IS NOT TRUE $q$),
      ('declutter_held', $q$ SELECT count(*) FROM public.declutter_admin_pending_items(false) $q$),
      ('declutter_ship_claims', $q$
        SELECT count(*) FROM public.declutter_admin_ship_claims_due() c WHERE NOT public.is_test_subject(c.seller_id) $q$),
      ('shops', $q$
        SELECT (SELECT count(*) FROM jsonb_array_elements(COALESCE(public.shops_admin_queue() -> 'problems', '[]'::jsonb)) x
                 WHERE (x ->> 'is_seed') IS DISTINCT FROM 'true')
             + (SELECT count(*) FROM jsonb_array_elements(COALESCE(public.shops_admin_queue() -> 'refunds', '[]'::jsonb)) x
                 WHERE (x ->> 'is_seed') IS DISTINCT FROM 'true'
                   AND (x ->> 'status' = 'held_for_review' OR (x ->> 'attempts')::integer >= 12))
             + (SELECT count(*) FROM jsonb_array_elements(COALESCE(public.shops_admin_queue() -> 'payouts', '[]'::jsonb)) x
                 WHERE (x ->> 'is_seed') IS DISTINCT FROM 'true'
                   AND ((x ->> 'on_hold')::boolean OR x ->> 'status' = 'held_for_review'
                        OR (x ->> 'status' = 'failed' AND (x ->> 'attempts')::integer >= 3)))
             + (SELECT count(*) FROM public.shops_admin_pending_items() i WHERE i.is_seed IS NOT TRUE)
             + (SELECT count(*) FROM (SELECT public.shops_admin_paperwork() AS w) p,
                       LATERAL jsonb_array_elements(COALESCE(p.w -> 'permits', '[]'::jsonb) || COALESCE(p.w -> 'registrations', '[]'::jsonb)) x
                 WHERE (x ->> 'is_seed') IS DISTINCT FROM 'true') $q$)
    ) AS t(name, sql)
  LOOP
    BEGIN
      v_n := NULL;
      EXECUTE v_part.sql INTO v_n USING v_test;
    EXCEPTION WHEN OTHERS THEN
      v_n := NULL;
      RAISE WARNING 'admin_queue_counts: % could not be read: %', v_part.name, SQLERRM;
    END;
    v_out := v_out || jsonb_build_object(v_part.name, v_n);
  END LOOP;
  RETURN v_out;
END;
$fn$;

REVOKE ALL ON FUNCTION public.admin_queue_counts() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_queue_counts() TO authenticated, service_role;

COMMENT ON FUNCTION public.admin_queue_counts() IS
  'JOB-583: the open count of every admin queue in one read, test subjects left out. A count that could not be read is null.';
