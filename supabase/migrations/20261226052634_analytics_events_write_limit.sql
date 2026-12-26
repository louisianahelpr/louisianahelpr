-- SEC-12 (audit 12-25): anyone, signed in or not, could add unlimited rows of any size to analytics_events, filling the
-- database and drowning the real numbers. error_logs has had a per-minute limit since Q113; this table had none.
--
-- The limits, against what prod holds (read 12-26): the busiest member wrote 16 rows in a minute and 1,169 in a day, all
-- guests together 25 in a minute and 1,175 in a day, and the largest row was 862 bytes.
--   member: 120 rows a minute and 5,000 in 24 hours; all guests together: 600 a minute and 20,000 in 24 hours;
--   one row: 4 KB.
-- The 24-hour limit is what bounds the table: 600 rows a minute alone is 864,000 a day, and cleanup_observability_tables
-- deletes a row only after 90 days. With both limits guests add at most about 80 MB a day and one member 20 MB.
-- A row over a limit is dropped without an error (as error_logs does): the app must never fail because of a statistic.
-- The drop is recorded in error_log_throttle_drops, once a minute at most, so check_error_log_throttle (every 5 minutes)
-- raises the same alert it raises for error_logs, and ops_alert_condition closes it on a clean minute.
-- Only rows the API writes as a guest or a member are counted (the WHEN clause reads the writing role); edge functions
-- and the database's own functions are never limited.
--
-- REPLAY-SAFETY: CREATE OR REPLACE, DROP TRIGGER IF EXISTS, DROP CONSTRAINT IF EXISTS + ADD.
-- Proof: src/test/pglite/accountSecurity1225.pglite.mjs.

-- The statements below lock tables members are using. Waiting behind a long query would queue every later read behind it,
-- so give up after 3s: the deploy fails and can be re-run.
SET lock_timeout = '3s';

-- DESTRUCTIVE-DDL-ACK: DROP CONSTRAINT public.error_log_throttle_drops.error_log_throttle_drops_drop_kind_check
-- ACK-REASON: the same CHECK is re-added on the next line with the three analytics kinds added to its list.
-- ACK-DATA-LOSS: none; a CHECK constraint holds no rows, and every existing row satisfies the wider list.
ALTER TABLE public.error_log_throttle_drops DROP CONSTRAINT IF EXISTS error_log_throttle_drops_drop_kind_check;
ALTER TABLE public.error_log_throttle_drops ADD CONSTRAINT error_log_throttle_drops_drop_kind_check CHECK (drop_kind IN ('guest', 'guest_fp', 'account', 'csp', 'analytics_guest', 'analytics_member', 'analytics_size'));

COMMENT ON TABLE public.error_log_throttle_drops IS
  'Q113: rows dropped by a write limit, per minute x backend pid x drop_kind. guest | guest_fp | account | csp: throttle_client_error_log, every row counted. analytics_guest | analytics_member | analytics_size (SEC-12): throttle_client_analytics_event, recorded once a minute at most, so dropped is not the size of the flood. Written only by record_error_log_throttle_drop; read by check_error_log_throttle and ops_alert_condition(''error-log-throttled''). 14 days kept.';

CREATE OR REPLACE FUNCTION public.throttle_client_analytics_event()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $fn$
DECLARE
  v_member_cap     CONSTANT int := 120;    -- one member, a minute
  v_guest_cap      CONSTANT int := 600;    -- all guests together, a minute
  v_member_day_cap CONSTANT int := 5000;   -- one member, 24 hours
  v_guest_day_cap  CONSTANT int := 20000;  -- all guests together, 24 hours
  v_row_bytes      CONSTANT int := 4096;
  v_drop text;
  v_n    int;
BEGIN
  -- The clock is the server's: a row dated by the client would sit outside the window that is counted.
  NEW.created_at := now();

  IF octet_length(coalesce(NEW.event, '')) + octet_length(coalesce(NEW.url, '')) + octet_length(coalesce(NEW.referrer, ''))
     + octet_length(coalesce(NEW.platform, '')) + octet_length(coalesce(NEW.properties::text, '')) > v_row_bytes THEN
    v_drop := 'analytics_size';
  ELSIF NEW.user_id IS NULL THEN
    SELECT count(*) INTO v_n FROM (
      SELECT 1 FROM public.analytics_events e
       WHERE e.user_id IS NULL AND e.created_at > now() - interval '1 minute' LIMIT v_guest_cap) x;
    IF v_n >= v_guest_cap THEN
      v_drop := 'analytics_guest';
    ELSE
      SELECT count(*) INTO v_n FROM (
        SELECT 1 FROM public.analytics_events e
         WHERE e.user_id IS NULL AND e.created_at > now() - interval '24 hours' LIMIT v_guest_day_cap) x;
      IF v_n >= v_guest_day_cap THEN v_drop := 'analytics_guest'; END IF;
    END IF;
  ELSE
    SELECT count(*) INTO v_n FROM (
      SELECT 1 FROM public.analytics_events e
       WHERE e.user_id = NEW.user_id AND e.created_at > now() - interval '1 minute' LIMIT v_member_cap) x;
    IF v_n >= v_member_cap THEN
      v_drop := 'analytics_member';
    ELSE
      SELECT count(*) INTO v_n FROM (
        SELECT 1 FROM public.analytics_events e
         WHERE e.user_id = NEW.user_id AND e.created_at > now() - interval '24 hours' LIMIT v_member_day_cap) x;
      IF v_n >= v_member_day_cap THEN v_drop := 'analytics_member'; END IF;
    END IF;
  END IF;

  IF v_drop IS NOT NULL THEN
    -- Once a minute is enough to raise the alert, and a flood then costs no write for each row it loses.
    IF NOT EXISTS (SELECT 1 FROM public.error_log_throttle_drops d
                    WHERE d.minute = date_trunc('minute', now()) AND d.drop_kind = v_drop) THEN
      PERFORM public.record_error_log_throttle_drop(v_drop);
    END IF;
    RETURN NULL;
  END IF;
  RETURN NEW;
END
$fn$;
REVOKE ALL ON FUNCTION public.throttle_client_analytics_event() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_analytics_events_00_throttle ON public.analytics_events;
CREATE TRIGGER trg_analytics_events_00_throttle BEFORE INSERT ON public.analytics_events
  FOR EACH ROW WHEN (current_user IN ('anon', 'authenticated'))
  EXECUTE FUNCTION public.throttle_client_analytics_event();

-- The alert's words, now that it speaks for two tables. Body = the newest definition (20261004004835), message only.
CREATE OR REPLACE FUNCTION public.check_error_log_throttle()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $chk$
DECLARE
  v_min_minutes CONSTANT int := 2;    -- "sustained": drops in >= 2 minutes ...
  v_lookback    CONSTANT int := 10;   -- ... of the last 10 complete minutes
  v_now_min  timestamptz := date_trunc('minute', now());
  v_minutes  int;
  v_dropped  bigint;
  v_by_kind  jsonb;
  v_raised   boolean := false;
BEGIN
  SELECT count(DISTINCT d.minute), coalesce(sum(d.dropped), 0)
    INTO v_minutes, v_dropped
    FROM public.error_log_throttle_drops d
   WHERE d.minute >= v_now_min - make_interval(mins => v_lookback)
     AND d.minute < v_now_min;
  SELECT coalesce(jsonb_object_agg(drop_kind, n), '{}'::jsonb) INTO v_by_kind
    FROM (SELECT d.drop_kind, sum(d.dropped) n FROM public.error_log_throttle_drops d
           WHERE d.minute >= v_now_min - make_interval(mins => v_lookback)
             AND d.minute < v_now_min
           GROUP BY d.drop_kind) k;

  IF v_minutes >= v_min_minutes AND NOT EXISTS (
    SELECT 1 FROM public.error_logs e
     WHERE coalesce(e.tags ->> 'origin', '') <> 'client' AND e.created_at > now() - interval '15 minutes'
       AND jsonb_typeof(e.tags) = 'object'
       AND e.tags ->> 'source' = 'error-log-throttled')
  THEN
    INSERT INTO public.error_logs (severity, message, tags, context)
    VALUES ('error',
            format('Client writes throttled: %s drops recorded in %s of the last %s minutes (%s). analytics_* kinds are analytics_events, recorded once a minute at most; the rest are error_logs, every row. See docs/OPEN.md Q113 and SEC-12.',
                   v_dropped, v_minutes, v_lookback, v_by_kind::text),
            jsonb_build_object('source', 'error-log-throttled', 'area', 'observability'),
            jsonb_build_object('dropped', v_dropped, 'minutes', v_minutes, 'lookback_minutes', v_lookback,
                               'by_kind', v_by_kind));
    v_raised := true;
  END IF;

  DELETE FROM public.error_log_throttle_drops WHERE minute < now() - interval '14 days';

  RETURN jsonb_build_object('ok', v_minutes < v_min_minutes, 'dropped', v_dropped, 'minutes', v_minutes,
                            'lookback_minutes', v_lookback, 'by_kind', v_by_kind, 'raised', v_raised);
END;
$chk$;
REVOKE ALL ON FUNCTION public.check_error_log_throttle() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.check_error_log_throttle() TO service_role;
RESET lock_timeout;
