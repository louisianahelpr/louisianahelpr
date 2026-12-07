-- SHO-383 (Shops audit 12-03, fix queue Q1-25): shop chats got no unread-message reminder (job and Declutter chats do).
--
-- Before: sweep_chat_unread_reminders (20261101200929, its only CREATE) ran two halves, job chats and Declutter order
-- and handover chats. Nothing reminded anyone about shop_talk_messages, so a shop owner who missed the one push for a
-- new message was never reminded, and neither was a buyer. Shop chats carry order questions, pickup times and
-- custom-order quotes.
--
-- Now, modelled line for line on sweep_declutter_talk_reminders (same file, same rungs and caps):
--   1. shop_talk_reminder_sends: one row per (recipient, message, rung), service role only.
--   2. sweep_shop_talk_reminders(p_now): for each (chat, recipient) the OLDEST message from the other side that is at
--      least 15 minutes and under 7 days old, newer than the recipient's read mark (shop_read_at / buyer_read_at), and
--      not answered since. "Answered" is worked out from sender_side, never sender_id: the shop side is the owner,
--      and sender_id is NULL once a sender deletes their account. Rung 1 at 15 minutes, rung 2 at 2 hours (and at
--      least 1 hour after rung 1), at most 2 per chat per recipient per Louisiana day, nothing in the quiet hours
--      (unread_reminder_quiet). Skipped: a blocked pair, a deleted sender (NULL sender_id), a shop that is not on
--      Helpr (NOT shop_state_ok), a seed shop, a recipient who is a test subject or has no Shops switch.
--      Sent with declutter_notify and the type 'shops_messages' named outright, so the notice keeps its kind if the
--      link ever changes; the link is the chat's own ('/shops/<shop>?talk=<talk>', the one the new-message notice
--      uses). Never the message words.
--   3. sweep_chat_unread_reminders is restated from its newest CREATE (20261101200929) with a third block,
--      'shop_chats', recorded on its own like the other two (log_cron_defect on failure). It already rides the
--      sweep-unread-message-reminders cron job (every 5 minutes), so no job is added; its expectation note is updated.
-- MONEY: none. AUTHZ: service role only (functions and table).
-- REPLAY-SAFE: CREATE TABLE IF NOT EXISTS, CREATE OR REPLACE, the note UPDATE is idempotent; grants by role name.
-- Proof: src/test/pglite/shopsTalkUnreadReminders.pglite.mjs (applied 3x; NEW_MIGRATION=skip is red).

CREATE TABLE IF NOT EXISTS public.shop_talk_reminder_sends (
  user_id uuid NOT NULL REFERENCES auth.users (id) ON DELETE CASCADE,
  message_id uuid NOT NULL REFERENCES public.shop_talk_messages (id) ON DELETE CASCADE,
  -- The chat, for the 2-a-day cap.
  talk_id uuid NOT NULL REFERENCES public.shop_talks (id) ON DELETE CASCADE,
  rung smallint NOT NULL CHECK (rung IN (1, 2)),
  sent_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, message_id, rung)
);
CREATE INDEX IF NOT EXISTS shop_talk_reminder_sends_day_idx ON public.shop_talk_reminder_sends (user_id, talk_id, sent_at);
ALTER TABLE public.shop_talk_reminder_sends ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.shop_talk_reminder_sends FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.shop_talk_reminder_sends TO service_role;

DO $do$
BEGIN
  IF to_regprocedure('public.attach_unconfirmed_email_gate()') IS NOT NULL THEN
    PERFORM public.attach_unconfirmed_email_gate();
  END IF;
END
$do$;

CREATE OR REPLACE FUNCTION public.sweep_shop_talk_reminders(p_now timestamptz DEFAULT now())
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  r record;
  v_sent integer := 0;
  v_rung smallint;
  v_day_start timestamptz := date_trunc('day', p_now AT TIME ZONE 'America/Chicago') AT TIME ZONE 'America/Chicago';
  v_today integer;
BEGIN
  IF public.unread_reminder_quiet(p_now) THEN
    RETURN 0;
  END IF;
  -- One row per (chat, recipient): the OLDEST message to them that is still unread and at least 15 minutes old.
  FOR r IN
    WITH msgs AS (
      SELECT t.id AS talk_id, m.id, m.created_at, m.sender_id, s.id AS shop_id, s.name AS shop_name, s.is_seed,
             CASE WHEN m.sender_side = 'buyer' THEN 'shop' ELSE 'buyer' END AS to_side,
             CASE WHEN m.sender_side = 'buyer' THEN s.owner_id ELSE t.buyer_id END AS to_id,
             CASE WHEN m.sender_side = 'buyer' THEN t.shop_read_at ELSE t.buyer_read_at END AS read_at,
             t.buyer_id, s.owner_id
        FROM public.shop_talk_messages m
        JOIN public.shop_talks t ON t.id = m.talk_id
        JOIN public.shops s ON s.id = t.shop_id
       WHERE m.created_at <= p_now - interval '15 minutes'
         AND m.created_at > p_now - interval '7 days'
    )
    SELECT DISTINCT ON (x.talk_id, x.to_id) x.*
      FROM msgs x
     WHERE x.to_id IS NOT NULL AND x.sender_id IS NOT NULL AND x.sender_id <> x.to_id
       AND (x.read_at IS NULL OR x.created_at > x.read_at)
       -- A reply reads it (by side: the shop's side is its owner, and a sender_id can be NULL).
       AND NOT EXISTS (SELECT 1 FROM public.shop_talk_messages y
                        WHERE y.talk_id = x.talk_id AND y.sender_side = x.to_side AND y.created_at > x.created_at)
       AND NOT COALESCE(public.are_users_blocked(x.buyer_id, x.owner_id), false)
       AND public.shop_state_ok(x.shop_id)
       AND NOT COALESCE(x.is_seed, false)
       AND NOT public.is_test_subject(x.to_id)
       AND public.feature_enabled_for_user('shops', x.to_id)
     ORDER BY x.talk_id, x.to_id, x.created_at
  LOOP
    IF NOT EXISTS (SELECT 1 FROM public.shop_talk_reminder_sends s
                    WHERE s.user_id = r.to_id AND s.message_id = r.id AND s.rung = 1) THEN
      v_rung := 1;
    ELSIF r.created_at <= p_now - interval '2 hours'
      AND NOT EXISTS (SELECT 1 FROM public.shop_talk_reminder_sends s
                       WHERE s.user_id = r.to_id AND s.message_id = r.id AND s.rung = 2)
      AND EXISTS (SELECT 1 FROM public.shop_talk_reminder_sends s
                   WHERE s.user_id = r.to_id AND s.message_id = r.id AND s.rung = 1
                     AND s.sent_at <= p_now - interval '1 hour') THEN
      v_rung := 2;
    ELSE
      CONTINUE;
    END IF;
    SELECT count(*) INTO v_today FROM public.shop_talk_reminder_sends s
     WHERE s.user_id = r.to_id AND s.talk_id = r.talk_id AND s.sent_at >= v_day_start;
    IF v_today >= 2 THEN
      CONTINUE;
    END IF;
    INSERT INTO public.shop_talk_reminder_sends (user_id, message_id, talk_id, rung, sent_at)
    VALUES (r.to_id, r.id, r.talk_id, v_rung, p_now)
    ON CONFLICT DO NOTHING;
    -- The two rungs differ in words, so an exact-duplicate filter never drops the second. Never the words themselves.
    PERFORM public.declutter_notify(r.to_id, 'shops_messages', 'Unread message',
      CASE WHEN r.to_side = 'shop'
           THEN 'A shopper is ' || CASE WHEN v_rung = 1 THEN 'waiting' ELSE 'still waiting' END
                || ' on your reply about ' || r.shop_name || '.'
           ELSE r.shop_name || ' is ' || CASE WHEN v_rung = 1 THEN 'waiting' ELSE 'still waiting' END
                || ' on your reply.' END
        || ' Next: open the message and reply.',
      '/shops/' || r.shop_id::text || '?talk=' || r.talk_id::text, r.sender_id);
    v_sent := v_sent + 1;
  END LOOP;
  RETURN v_sent;
END;
$fn$;
REVOKE ALL ON FUNCTION public.sweep_shop_talk_reminders(timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.sweep_shop_talk_reminders(timestamptz) TO service_role;

-- Restated from its newest CREATE (20261101200929); only the lines marked "SHO-383" change. All three chats' unread
-- sweeps in one call, for the one cron job. Each half runs in its own block and is recorded on its own: its count in
-- the job's cron_run_log row, or, when it fails, NULL there, its name in "failed" and a cron defect.
CREATE OR REPLACE FUNCTION public.sweep_chat_unread_reminders(p_now timestamptz DEFAULT now())
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_jobs integer;
  v_declutter integer;
  v_shops integer;
  v_failed text[] := ARRAY[]::text[];
BEGIN
  BEGIN
    v_jobs := public.sweep_unread_message_reminders(p_now);
  EXCEPTION WHEN OTHERS THEN
    v_failed := array_append(v_failed, 'job_chats');
    PERFORM public.log_cron_defect('sweep_chat_unread_reminders', 'sweep_unread_message_reminders', SQLERRM, NULL);
  END;
  BEGIN
    v_declutter := public.sweep_declutter_talk_reminders(p_now);
  EXCEPTION WHEN OTHERS THEN
    v_failed := array_append(v_failed, 'declutter_chats');
    PERFORM public.log_cron_defect('sweep_chat_unread_reminders', 'sweep_declutter_talk_reminders', SQLERRM, NULL);
  END;
  -- SHO-383: shop chats.
  BEGIN
    v_shops := public.sweep_shop_talk_reminders(p_now);
  EXCEPTION WHEN OTHERS THEN
    v_failed := array_append(v_failed, 'shop_chats');
    PERFORM public.log_cron_defect('sweep_chat_unread_reminders', 'sweep_shop_talk_reminders', SQLERRM, NULL);
  END;
  RETURN jsonb_build_object('job_chats', v_jobs, 'declutter_chats', v_declutter, 'shop_chats', v_shops)
         || CASE WHEN cardinality(v_failed) > 0 THEN jsonb_build_object('failed', to_jsonb(v_failed)) ELSE '{}'::jsonb END;
END;
$fn$;
REVOKE ALL ON FUNCTION public.sweep_chat_unread_reminders(timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.sweep_chat_unread_reminders(timestamptz) TO service_role;

DO $do$
BEGIN
  IF to_regclass('public.cron_work_expectations') IS NOT NULL THEN
    UPDATE public.cron_work_expectations
       SET note = 'Owner 11-01: a job-chat message, and (lead 11-01) a Declutter order or handover chat message, and (SHO-383, 12-06) a shop chat message, unread at 15 minutes and at 2 hours reminds its recipient (2 a day per conversation, none 9 PM-8 AM).'
     WHERE jobname = 'sweep-unread-message-reminders';
  END IF;
END
$do$;
