-- BDQ-09: a test row never keeps a real alert out of Slack.
--
-- What was there: notify_slack_on_error_log posts one alert per source per hour. It skips test rows itself, but it
-- counted them when it asked "was there one already?". Two test payouts are held for review and write a row every night
-- at 00:08 UTC, in the same run that writes a real held payout's row, so the real one stayed quiet.
--
-- The count now leaves test rows out, as it already leaves out rows a browser wrote and record-only rows: only a row that
-- could itself have posted may mute the next one. Restated from 20261103203658 with the line marked BDQ-09 added and
-- nothing else changed. Replay-safe. Proof: src/test/pglite/testAlertsNeverMuteReal.pglite.mjs.

CREATE OR REPLACE FUNCTION public.notify_slack_on_error_log()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $fn$
DECLARE
  v_recent   int;
  v_title    text;
  v_source   text;
  v_window   interval;
  v_alert_sev text;
  v_critical_sources CONSTANT text[] := ARRAY[
    'detect_stuck_payments',
    'auto_start_due_jobs',
    'detect_suspicious_user_patterns',
    'rls-escalation-refused'
  ];
BEGIN
  v_source := COALESCE(
    CASE WHEN jsonb_typeof(NEW.tags) = 'object' THEN COALESCE(NEW.tags ->> 'source', NEW.tags ->> 'area') END,
    'app');

  -- UNCHANGED AND LOAD-BEARING. A row a browser can write must never page an
  -- operator. Stamped by trg_error_logs_stamp_origin from `current_user`,
  -- which a client cannot choose. Now that every severity posts, this is the
  -- only thing between a forged 'warning' and #ops-alerts.
  IF NEW.tags ->> 'origin' = 'client' THEN
    RETURN NEW;
  END IF;

  -- ADDED 20261103203658 (Q2368, lead 11-03): stripe-connect's record-only rows (a member's payout-account reset,
  -- the webhook closing a dead account's cached gate) are the durable record of a change, not something broken.
  -- They never page; they stay in error_logs.
  IF public.error_log_is_record_only(NEW.tags) THEN
    RETURN NEW;
  END IF;

  -- Seed/E2E data (tags.seed or a '-seed' source) goes to the daily digest,
  -- which lists every error_logs row by source. It never pages. Real rows are
  -- untouched (20260923052520).
  IF public.error_log_is_seed(NEW.tags) THEN
    RETURN NEW;
  END IF;

  -- One post per source per window; the window is the severity's cadence.
  -- Mirrored in alertPolicy.ts SLACK_THROTTLE_MINUTES.
  v_window := CASE NEW.severity
                WHEN 'fatal'   THEN interval '10 minutes'
                WHEN 'error'   THEN interval '60 minutes'
                WHEN 'warning' THEN interval '240 minutes'
                WHEN 'info'    THEN interval '720 minutes'
                ELSE interval '60 minutes'   -- an unreadable severity is not one to quietly drop
              END;

  -- A money/security source keeps the fastest cadence whatever it carries.
  IF v_source = ANY (v_critical_sources) THEN
    v_window := interval '10 minutes';
  END IF;

  SELECT count(*) INTO v_recent
  FROM public.error_logs e
  WHERE coalesce(e.tags ->> 'origin', '') <> 'client' AND e.id <> NEW.id
    -- ADDED 20261103203658 (Q2368): a record-only row never posted, so it must not mute the next real post.
    AND NOT public.error_log_is_record_only(e.tags)
    -- ADDED (BDQ-09): neither did a test row (the return above), so it must not either.
    AND NOT public.error_log_is_seed(e.tags)
    AND e.created_at > now() - v_window
    AND COALESCE(e.severity, '') = COALESCE(NEW.severity, '')
    AND (jsonb_typeof(e.tags) = 'object'
         AND COALESCE(e.tags ->> 'source', e.tags ->> 'area') = v_source);
  IF v_recent > 0 THEN
    RETURN NEW;
  END IF;

  -- fatal/error -> critical (alertPolicy's existing rule); warning and info
  -- keep their own icon and colour so a page still means "something is broken".
  v_alert_sev := CASE
                   WHEN v_source = ANY (v_critical_sources) THEN 'critical'
                   WHEN NEW.severity IN ('fatal', 'error') THEN 'critical'
                   WHEN NEW.severity = 'warning' THEN 'warning'
                   WHEN NEW.severity = 'info' THEN 'info'
                   ELSE 'critical'
                 END;

  -- The DB severity is in the title because it has four values and the channel
  -- shows three; without this a reader cannot tell an error from a fatal.
  v_title := left(format('[%s/%s] %s', upper(COALESCE(NEW.severity, '?')), v_source, NEW.message), 140);

  BEGIN
    PERFORM net.http_post(
      url := (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'supabase_url')
             || '/functions/v1/slack-ops-alert',
      headers := jsonb_build_object(
        'Authorization', 'Bearer ' || (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'service_role_key'),
        'Content-Type', 'application/json'),
      body := jsonb_build_object(
        'kind', 'custom',
        'severity', v_alert_sev,
        'title', v_title,
        'message', left(COALESCE(NEW.message, ''), 900),
        'fields', jsonb_build_object(
          'url', COALESCE(NEW.url, '—'),
          'db_severity', COALESCE(NEW.severity, '?'),
          'error_logs.id', NEW.id::text),
        'link', '/admin?view=health'));
  EXCEPTION WHEN OTHERS THEN
    -- Slack is the notification; error_logs is the durable record. A failed
    -- post must never take the writing transaction down with it.
    NULL;
  END;
  RETURN NEW;
END;
$fn$;

REVOKE ALL ON FUNCTION public.notify_slack_on_error_log() FROM PUBLIC, anon, authenticated;
