-- FTU-0583: a phone alert that falls in a member's quiet hours comes when they end, instead of never.
--
-- send-push-notification dropped it: the bell row and the email were there, the phone stayed silent for good. A job offer
-- made at 10:30 PM was not on the phone at 7 AM. Texts already wait (sms_claim_due); now the phone alert does too.
--
--   hold_push_for_quiet_hours(notice)  send-push-notification calls it where it used to drop the alert. One row a notice.
--   release_held_pushes()              7 times an hour, a minute after the full hour first: a member whose hours are over gets each waiting alert once.
--                                      The row is settled and the push queued in ONE transaction, so it can never go twice.
--   held_push_left_out(notice)         why an alert is no use any more, or NULL to send it: read in the app, switched off
--                                      since, its time is over (email_queue_rule's ends, one list for email and phone),
--                                      the job or item is gone, the offer is answered, or a newer line from the same chat.
--
-- Not held: a rental emergency (it is never stopped by quiet hours) and "Send a test" (the screen says quiet hours held it).
-- The bell rows are not written, changed or read by anybody new. A held row goes with its notice (ON DELETE CASCADE).
--
-- REPLAY-SAFE. MONEY: none. AUTHZ: a new table and three functions, all service_role only.
-- Proof: src/test/pglite/heldPushes.pglite.mjs. Guards: src/test/edge/heldPushes.test.ts, src/test/emailTitlesHaveAnEnd.test.ts.

CREATE TABLE IF NOT EXISTS public.held_pushes (
  notification_id uuid PRIMARY KEY REFERENCES public.notifications(id) ON DELETE CASCADE,
  held_at    timestamptz NOT NULL DEFAULT now(),
  status     text NOT NULL DEFAULT 'held' CHECK (status IN ('held', 'released', 'left_out')),
  reason     text,
  settled_at timestamptz
);
COMMENT ON TABLE public.held_pushes IS
  'Phone alerts that fell in quiet hours (FTU-0583). held: waits; released: handed to send-push-notification once; left_out: no use by then, reason says why.';
CREATE INDEX IF NOT EXISTS held_pushes_waiting ON public.held_pushes (held_at) WHERE status = 'held';
ALTER TABLE public.held_pushes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.held_pushes FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.held_pushes TO service_role;

DO $gate$
BEGIN
  IF to_regprocedure('public.attach_unconfirmed_email_gate()') IS NOT NULL THEN
    PERFORM public.attach_unconfirmed_email_gate();
  END IF;
END
$gate$;

-- 'held', or 'not_held' for a notice that is gone or is only a test of the device.
CREATE OR REPLACE FUNCTION public.hold_push_for_quiet_hours(p_notification_id uuid)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $fn$
BEGIN
  INSERT INTO public.held_pushes (notification_id)
  SELECT n.id FROM public.notifications n
   WHERE n.id = p_notification_id
     AND NOT (n.type = 'info' AND n.title = 'Test from Helpr')
  ON CONFLICT (notification_id) DO NOTHING;
  IF EXISTS (SELECT 1 FROM public.held_pushes h WHERE h.notification_id = p_notification_id AND h.status = 'held') THEN
    RETURN 'held';
  END IF;
  RETURN 'not_held';
END;
$fn$;
REVOKE ALL ON FUNCTION public.hold_push_for_quiet_hours(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.hold_push_for_quiet_hours(uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.held_push_left_out(p_notification_id uuid, p_now timestamptz DEFAULT NULL)
RETURNS text
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $fn$
DECLARE
  n        public.notifications;
  prefs    public.notification_preferences;
  v_job    public.jobs;
  v_now    timestamptz := COALESCE(p_now, now());
  v_end    timestamptz;
  v_kind   text;
  v_always boolean;
  v_col    text;
  v_on     boolean;
  v_ref    uuid;
BEGIN
  SELECT * INTO n FROM public.notifications WHERE id = p_notification_id;
  IF n.id IS NULL THEN RETURN 'notice_gone'; END IF;
  IF n.read IS TRUE THEN RETURN 'seen_in_app'; END IF;
  IF n.created_at < v_now - interval '24 hours' THEN RETURN 'too_old'; END IF;

  -- The switches as they are NOW, in fan_out_push_on_notification's order: turned off overnight means no alert.
  SELECT * INTO prefs FROM public.notification_preferences WHERE user_id = n.user_id;
  IF prefs.user_id IS NOT NULL THEN
    IF prefs.push_enabled IS NOT TRUE THEN RETURN 'push_off'; END IF;
    SELECT k.kind, k.always_on, k.pref_column INTO v_kind, v_always, v_col
      FROM public.job_reminder_kind(n.type, n.title, n.message) k;
    IF v_kind IS NULL OR (v_always IS NOT TRUE AND v_col IS NULL) THEN
      v_always := false;
      v_col := public.notification_pref_column(n.type, n.title);
    END IF;
    IF v_always IS NOT TRUE AND v_col IS NOT NULL THEN
      EXECUTE format('SELECT ($1).%I', v_col) INTO v_on USING prefs;
      IF v_on IS NOT TRUE THEN RETURN 'switched_off'; END IF;
    END IF;
  END IF;

  -- The time is over: the end each title has for a late email is its end on a phone too.
  SELECT r.good_until INTO v_end
    FROM public.email_queue_rule('transactional_emails',
           jsonb_build_object('label', 'notification_held_push',
                              'notice', jsonb_build_object('title', n.title, 'job_id', n.job_id)),
           n.created_at) r;
  IF v_end <= v_now THEN RETURN 'time_over'; END IF;

  IF n.job_id IS NOT NULL THEN
    SELECT * INTO v_job FROM public.jobs WHERE id = n.job_id;
  END IF;

  -- "New job posted", when somebody else has it by now (a crew with a free spot is still news).
  IF n.type = 'job_match' AND n.job_id IS NOT NULL
     AND NOT (public.job_announceable_to(v_job, n.user_id) OR COALESCE(public.crew_spots_open(n.job_id), 0) > 0) THEN
    RETURN 'job_taken';
  END IF;
  IF n.type = 'job_match' AND n.link ~ '^/quotes/send/[0-9a-f-]{36}$' THEN
    v_ref := right(n.link, 36)::uuid;
    IF NOT EXISTS (SELECT 1 FROM public.job_quote_requests q
                    WHERE q.id = v_ref AND public.quote_request_announceable_to(q, n.user_id)) THEN
      RETURN 'job_taken';
    END IF;
  END IF;

  -- An offer that was answered, taken back or ran out.
  IF n.type = 'new_offers' AND n.job_id IS NOT NULL
     AND n.title IN ('You got a direct job offer!', 'New job offer', 'Answer your job offer', 'Job offer closes soon')
     AND (v_job.offered_to_helper_id = n.user_id AND v_job.direct_offer_status = 'pending'
          AND COALESCE(v_job.direct_offer_expires_at, 'infinity') > v_now) IS NOT TRUE
     -- An applicant's offer waits on helper_id (a crew's on its own row) until they accept it, by response_deadline.
     AND (v_job.helper_id = n.user_id AND v_job.status = 'accepted' AND v_job.helper_confirmed_at IS NULL
          AND COALESCE(v_job.response_deadline, 'infinity') > v_now) IS NOT TRUE
     AND NOT EXISTS (SELECT 1 FROM public.group_job_helpers g
                      WHERE g.job_id = n.job_id AND g.helper_id = n.user_id AND g.helper_confirmed_at IS NULL
                        AND COALESCE(g.response_deadline, 'infinity') > v_now) THEN
    RETURN 'offer_over';
  END IF;

  -- "Pick a Helpr", when the job is filled or called off.
  IF n.type = 'application' AND n.job_id IS NOT NULL
     AND n.title IN ('New application', 'New applicants', 'Your applicants are waiting')
     AND v_job.status IS DISTINCT FROM 'open' AND COALESCE(public.crew_spots_open(n.job_id), 0) = 0 THEN
    RETURN 'job_taken';
  END IF;

  -- Declutter: an item somebody else bought, an offer that is no longer open.
  IF n.type IN ('declutter_price_drops', 'declutter_wanted') AND n.link ~ '^/declutter/item/[0-9a-f-]{36}' THEN
    v_ref := substring(n.link FROM '^/declutter/item/([0-9a-f-]{36})')::uuid;
    IF NOT EXISTS (SELECT 1 FROM public.declutter_items i
                    WHERE i.id = v_ref AND i.status = 'live' AND NOT COALESCE(i.seller_hidden, false)) THEN
      RETURN 'item_gone';
    END IF;
  END IF;
  IF n.type = 'declutter_offers' AND n.link ~ '[?&]offer=[0-9a-f-]{36}'
     AND n.title IN ('New offer', 'New counteroffer', 'Answer the offer', 'Offer closes soon') THEN
    v_ref := substring(n.link FROM '[?&]offer=([0-9a-f-]{36})')::uuid;
    IF NOT EXISTS (SELECT 1 FROM public.declutter_offers o
                    WHERE o.id = v_ref AND o.status = 'open' AND COALESCE(o.respond_by, 'infinity') > v_now) THEN
      RETURN 'offer_over';
    END IF;
  END IF;

  -- One chat rings once in the morning: its newest line. The reminder about it is not a second ring.
  IF n.type IN ('message', 'shops_messages') AND n.link IS NOT NULL AND EXISTS (
       SELECT 1 FROM public.held_pushes h
         JOIN public.notifications m ON m.id = h.notification_id
        WHERE m.user_id = n.user_id AND m.type = n.type AND m.link = n.link AND m.id <> n.id
          AND m.read IS NOT TRUE
          AND (h.status = 'held' OR h.settled_at = now())
          AND CASE WHEN n.title = 'Unread message' THEN m.title <> 'Unread message' OR (m.created_at, m.id) > (n.created_at, n.id)
                   ELSE (m.created_at, m.id) > (n.created_at, n.id)
                        AND m.title <> 'Unread message' AND (m.title <> 'Job update' OR n.title = 'Job update') END) THEN
    RETURN 'newer_message';
  END IF;

  RETURN NULL;
END;
$fn$;
REVOKE ALL ON FUNCTION public.held_push_left_out(uuid, timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.held_push_left_out(uuid, timestamptz) TO service_role;

-- p_now: the clock the decisions read (NULL = now()). The cron never passes it; the PGlite proof does.
CREATE OR REPLACE FUNCTION public.release_held_pushes(p_now timestamptz DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $fn$
DECLARE
  r          record;
  v_now      timestamptz := COALESCE(p_now, now());
  v_url      text;
  v_key      text;
  v_reason   text;
  v_released integer := 0;
  v_left_out integer := 0;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.held_pushes WHERE status = 'held') THEN
    RETURN jsonb_build_object('released', 0, 'left_out', 0);
  END IF;
  v_url := public.get_supabase_url();
  v_key := public.get_service_role_key();
  IF v_url IS NULL OR v_key IS NULL THEN
    -- They keep waiting: nothing is settled that was not sent.
    PERFORM public.log_cron_defect('release_held_pushes', 'vault', 'vault secrets missing: held phone alerts keep waiting');
    RETURN jsonb_build_object('released', 0, 'left_out', 0, 'blocked', true);
  END IF;

  FOR r IN
    SELECT n.id, n.user_id, n.title, n.message, n.link, n.type
      FROM public.held_pushes h
      JOIN public.notifications n ON n.id = h.notification_id
      LEFT JOIN public.notification_preferences p ON p.user_id = n.user_id
     WHERE h.status = 'held'
       -- The member's quiet hours as they are set now: over, moved or switched off.
       AND public.sms_quiet_release(v_now, p.quiet_start, p.quiet_end) <= v_now
     ORDER BY n.created_at, n.id
     LIMIT 500
       FOR UPDATE OF h SKIP LOCKED
  LOOP
    BEGIN
      v_reason := public.held_push_left_out(r.id, p_now);
    EXCEPTION WHEN OTHERS THEN
      -- A check that breaks must not cost the member the alert: it goes, and ops is told.
      v_reason := NULL;
      PERFORM public.log_cron_defect('release_held_pushes', r.id::text, SQLERRM);
    END;

    UPDATE public.held_pushes
       SET status = CASE WHEN v_reason IS NULL THEN 'released' ELSE 'left_out' END, reason = v_reason, settled_at = now()
     WHERE notification_id = r.id AND status = 'held';

    IF v_reason IS NOT NULL THEN
      v_left_out := v_left_out + 1;
      CONTINUE;
    END IF;
    PERFORM net.http_post(
      url := v_url || '/functions/v1/send-push-notification',
      headers := jsonb_build_object('Authorization', 'Bearer ' || v_key, 'Content-Type', 'application/json'),
      body := jsonb_build_object(
        'user_id', r.user_id, 'title', r.title, 'body', r.message, 'link', r.link,
        'thread_id', r.type, 'notification_id', r.id,
        -- Quiet hours were read here, a moment ago: the sender must not hold it a second time.
        'after_quiet_hours', true));
    v_released := v_released + 1;
  END LOOP;
  RETURN jsonb_build_object('released', v_released, 'left_out', v_left_out);
END;
$fn$;
REVOKE ALL ON FUNCTION public.release_held_pushes(timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.release_held_pushes(timestamptz) TO service_role;

DO $do$
BEGIN
  IF to_regclass('public.cron_work_expectations') IS NOT NULL THEN
    INSERT INTO public.cron_work_expectations (jobname, expected_max_gap, note, work_visibility, work_exempt_reason)
    VALUES ('release-held-pushes', interval '45 minutes',
            'Phone alerts held in quiet hours (FTU-0583): 7 times an hour, sends each one once when that member''s quiet hours are over, or settles it as left_out with the reason.',
            'exempt',
            'Nobody''s quiet hours ending is the normal run. Every row settles to a status in held_pushes, and a run that cannot send reports through log_cron_defect.')
    ON CONFLICT (jobname) DO UPDATE SET expected_max_gap = EXCLUDED.expected_max_gap, note = EXCLUDED.note,
      work_visibility = EXCLUDED.work_visibility, work_exempt_reason = EXCLUDED.work_exempt_reason;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_namespace WHERE nspname = 'cron') THEN
    -- Most quiet hours end on the hour. These are the minutes with room for one more job (cronStartsSpreadAcrossMinutes).
    PERFORM cron.schedule('release-held-pushes', '1,5,18,26,36,48,55 * * * *',
      $c$SELECT public.cron_record_work('release-held-pushes', to_jsonb(public.release_held_pushes()));$c$);
  END IF;
END
$do$;
