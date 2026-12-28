-- BDQ-01 and BDQ-02: when the live database stops without a clean shutdown, one person hears it, once.
--
-- What was there: it stopped at 2:21 AM Central on 2026-12-28 for about 45 seconds, the second time in 8 days, and nobody
-- was told. sweep_cron_blackouts needs a 15-minute gap and sweep_cron_startup_failures needs three failed runs. The same
-- stop emptied net._http_response (an unlogged table), so the answers of 64 scheduled requests from 24 jobs, the daily
-- money check among them, were lost and every watcher read "nothing failed".
--
-- What can be known about the reason, read on 2026-12-28 from db_saturation_samples, pg_cron and the Postgres log: 29 of
-- 60 connections, the longest query 0.1 s, 18 calls a second one minute before; Postgres logged nothing at all before it
-- started again (no crash, no "out of memory", no shutdown request), and the API server restarted in the same second. So
-- the whole machine stopped, and only Supabase can say why.
--
-- sweep_server_restart, twice an hour, looks only at a restart less than an hour old:
--   * a CLEAN one (Supabase's own maintenance keeps the unlogged answers) is nobody's work: nothing is written;
--   * an unclean one writes ONE error_logs row, which the existing trigger posts to Slack. It says when, for how long,
--     how many times in 30 days, what to do, and which daily jobs lost their answer;
--   * money-reconciliation only reads, so when its answer was lost it is asked again.
-- It closes its own alert after 7 days without another. Replay-safe. Proof: src/test/pglite/serverRestartTold.pglite.mjs.

CREATE OR REPLACE FUNCTION public.sweep_server_restart()
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $fn$
DECLARE
  v_start  timestamptz := pg_postmaster_start_time();
  v_oldest timestamptz;
  v_last   timestamptz;
  v_down   integer;
  v_times  integer;
  v_lost   text[] := '{}';
  v_again  text[] := '{}';
  r        record;
BEGIN
  UPDATE public.ops_alert_ledger
     SET status = 'closed', closed_at = now(), updated_at = now(),
         closed_evidence = format('sweep_server_restart at %s: no other unclean stop for 7 days', now())
   WHERE source = 'db-restarted' AND status <> 'closed' AND last_seen < now() - interval '7 days';

  IF v_start < now() - interval '1 hour'
     OR to_regclass('net._http_response') IS NULL OR to_regclass('cron.job_run_details') IS NULL THEN
    RETURN jsonb_build_object('restarted', false);
  END IF;
  IF EXISTS (SELECT 1 FROM public.error_logs e
              WHERE COALESCE(e.tags ->> 'origin', '') <> 'client' AND e.tags ->> 'source' = 'db-restarted'
                AND e.context ->> 'started_at' = v_start::text) THEN
    RETURN jsonb_build_object('restarted', true, 'reported', false);
  END IF;
  -- Answers older than this start survived, so the shutdown was clean.
  SELECT min(created) INTO v_oldest FROM net._http_response;
  IF v_oldest < v_start THEN
    RETURN jsonb_build_object('restarted', true, 'clean', true, 'reported', false);
  END IF;

  SELECT max(x.start_time) INTO v_last
    FROM (SELECT d.start_time FROM cron.job_run_details d ORDER BY d.runid DESC LIMIT 2000) x
   WHERE x.start_time < v_start;
  v_down := GREATEST(1, ceil(extract(epoch FROM v_start - COALESCE(v_last, v_start)) / 60))::integer;
  SELECT count(*) + 1 INTO v_times FROM public.error_logs e
   WHERE COALESCE(e.tags ->> 'origin', '') <> 'client' AND e.tags ->> 'source' = 'db-restarted'
     AND e.created_at > now() - interval '30 days';

  -- Requests a job sent in the hour before the stop whose answer is in neither place. The hourly copy keeps the rest.
  SELECT COALESCE(array_agg(DISTINCT t.jobname ORDER BY t.jobname), '{}') INTO v_lost
    FROM public.cron_http_requests t
   WHERE t.created_at BETWEEN v_start - interval '65 minutes' AND v_start
     AND NOT EXISTS (SELECT 1 FROM public.cron_run_log l
                      WHERE l.response_id = t.request_id
                        AND l.occurred_at BETWEEN t.created_at AND t.created_at + interval '15 minutes');

  -- Read-only daily jobs only: a second run can change nothing. Everything else repeats by itself within the hour, or is
  -- run_missed_cron_catch_up's to decide.
  FOR r IN SELECT j.jobname, j.command FROM cron.job j
            WHERE j.active AND j.jobname = 'money-reconciliation' AND j.jobname = ANY (v_lost) LOOP
    BEGIN
      EXECUTE r.command;
      v_again := v_again || r.jobname;
    EXCEPTION WHEN OTHERS THEN
      PERFORM public.log_cron_defect('sweep_server_restart', r.jobname, SQLERRM, '{}'::jsonb);
    END;
  END LOOP;

  INSERT INTO public.error_logs (severity, message, tags, context)
  VALUES ('error',
          format('The live database stopped without a clean shutdown and started again — back at %s Central after about %s minute(s); time %s in 30 days. It works again. To do: ask Supabase support why (their dashboard, Support, project fncmgoasalhdgfwzhsqa, with this time). %s job(s) lost the answer of their last run%s.',
                 to_char(v_start AT TIME ZONE 'America/Chicago', 'Mon FMDD, FMHH12:MI AM'), v_down, v_times, cardinality(v_lost),
                 CASE WHEN cardinality(v_again) > 0 THEN '; asked again: ' || array_to_string(v_again, ', ') ELSE '' END),
          jsonb_build_object('source', 'db-restarted', 'area', 'database'),
          jsonb_build_object('started_at', v_start::text, 'last_seen_up', v_last, 'down_minutes', v_down,
                             'times_in_30_days', v_times, 'lost_answers', to_jsonb(v_lost), 'asked_again', to_jsonb(v_again)));
  RETURN jsonb_build_object('restarted', true, 'reported', true, 'lost_answers', cardinality(v_lost), 'asked_again', cardinality(v_again));
END;
$fn$;
REVOKE ALL ON FUNCTION public.sweep_server_restart() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.sweep_server_restart() TO service_role;

DO $do$
BEGIN
  IF to_regclass('public.cron_work_expectations') IS NOT NULL THEN
    INSERT INTO public.cron_work_expectations (jobname, expected_max_gap, note, work_visibility, work_exempt_reason)
    VALUES ('sweep-server-restart', interval '2 hours',
            'BDQ-01: twice an hour, reports a database stop without a clean shutdown, once.',
            'exempt', 'Monitor: no restart to report is the healthy state.')
    ON CONFLICT (jobname) DO UPDATE SET expected_max_gap = EXCLUDED.expected_max_gap, note = EXCLUDED.note,
      work_visibility = EXCLUDED.work_visibility, work_exempt_reason = EXCLUDED.work_exempt_reason;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_namespace WHERE nspname = 'cron') THEN
    PERFORM cron.schedule('sweep-server-restart', '1,31 * * * *',
      $c$SELECT public.cron_record_work('sweep-server-restart', to_jsonb(public.sweep_server_restart()));$c$);
  END IF;
END
$do$;
