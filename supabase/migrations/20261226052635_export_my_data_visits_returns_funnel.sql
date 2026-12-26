-- SEC-13 (audit 12-25): Download My Data left out three kinds of record the export inventory had marked as owed.
--   job_visits              asks to see a job first: the Helpr who asked and the poster of the job, who both read the row.
--   job_missed_returns      a report that somebody missed a continue day: whoever filed it, and the job's poster and Helpr,
--                           who both read it. The staff member who closed it is left out.
--   declutter_funnel_events the member's own buying steps in Declutter.
--
-- The live body is rewritten in place (the form the guards replay, scripts/lib/functionRewrites.mjs), so a later version
-- of the function is never rolled back by this file. REPLAY-SAFETY: a body that already has the sections is left alone.
-- Proof: src/test/pglite/accountSecurity1225.pglite.mjs.
DO $do$
DECLARE
  r record;
  v_def text;
  v_new text;
BEGIN
  FOR r IN
    SELECT * FROM (VALUES
      (1, 'export_my_data', $p$v_out := v_out \|\| v_t; v_t := jsonb_build_object\('job_continue_days',$p$,
       $q$v_out := v_out || v_t; v_t := jsonb_build_object('job_visits', (SELECT coalesce(jsonb_agg(to_jsonb(t) ORDER BY t.created_at), '[]'::jsonb) FROM public.job_visits t
      WHERE t.helper_id = v_uid OR t.cancelled_by = v_uid
        OR t.job_id IN (SELECT j.id FROM public.jobs j WHERE j.customer_id = v_uid)));
  v_out := v_out || v_t; v_t := jsonb_build_object('job_missed_returns', (SELECT coalesce(jsonb_agg(to_jsonb(t) - 'resolved_by' ORDER BY t.created_at), '[]'::jsonb) FROM public.job_missed_returns t
      WHERE t.reported_by = v_uid
        OR t.job_id IN (SELECT j.id FROM public.jobs j WHERE j.customer_id = v_uid OR j.helper_id = v_uid)));
  v_out := v_out || v_t; v_t := jsonb_build_object('declutter_funnel_events', (SELECT coalesce(jsonb_agg(to_jsonb(t) ORDER BY t.id), '[]'::jsonb) FROM public.declutter_funnel_events t
      WHERE t.member_id = v_uid));
  \&$q$, '')
    ) AS x(ord, fn, pattern, replacement, flags) ORDER BY ord
  LOOP
    SELECT pg_get_functiondef(p.oid) INTO v_def FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
     WHERE n.nspname = 'public' AND p.proname = r.fn LIMIT 1;
    CONTINUE WHEN v_def IS NULL OR position('public.job_visits t' IN v_def) > 0;
    v_new := regexp_replace(v_def, r.pattern, r.replacement, r.flags);
    IF v_new = v_def THEN
      RAISE EXCEPTION 'SEC-13: % has no job_continue_days section to go before', r.fn;
    END IF;
    EXECUTE v_new;
  END LOOP;
END
$do$;
