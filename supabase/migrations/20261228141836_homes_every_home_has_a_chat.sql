-- HOM-22, HOM-23 (homes audit 12-27).
--
-- WHAT WAS WRONG
--   HOM-23  A landlord whose rent payment was disputed was told to "talk it through in Messages", but a landlord and a
--           tenant had no chat: a Homes chat belonged to a listing, and a tenant who joined by link has none.
--   HOM-22  A Homes message that nobody opened was never followed by a reminder, as job, Declutter and shop chats are.
--
-- FIX
--   1. A Homes chat belongs to a listing or to a tenancy (home_talks.tenancy_id), exactly one of the two. The landlord is
--      the 'owner' side and the tenant the 'member' side, so everything that reads a side keeps working: the contact
--      filter, the block check, 30 messages an hour, reports, Download My Data.
--   2. rentals_open_home_talk(tenancy): either side of a live tenancy, or of one that ended within 90 days (as long as
--      the rent record stays open), opens the one chat about that home.
--   3. Names stay as they were: the other person's first word only.
--   4. sweep_home_talk_reminders: the reminder the other three chats have (15 minutes, 2 hours, at most 2 a day, none at
--      night), run by the same job.
--
-- MONEY: none. AUTHZ: only the two sides of the listing or the tenancy, behind the hidden switch. The tables keep no
-- member grant. REPLAY-SAFE: applied 3x.
-- Proof: src/test/pglite/homesAudit1227.pglite.mjs (HOM-22, HOM-23). Guard: src/test/homesAudit1227/chats.test.tsx.

ALTER TABLE public.home_talks ALTER COLUMN listing_id DROP NOT NULL;
ALTER TABLE public.home_talks ADD COLUMN IF NOT EXISTS tenancy_id uuid REFERENCES public.rental_tenancies(id) ON DELETE CASCADE;
ALTER TABLE public.home_talks DROP CONSTRAINT IF EXISTS home_talks_about_one_thing;
ALTER TABLE public.home_talks ADD CONSTRAINT home_talks_about_one_thing CHECK (num_nonnulls(listing_id, tenancy_id) = 1);
CREATE UNIQUE INDEX IF NOT EXISTS home_talks_one_per_tenancy ON public.home_talks (tenancy_id) WHERE tenancy_id IS NOT NULL;

-- What a chat is about, for every function below: the owner's side, the words for it, and whether it is open.
CREATE OR REPLACE FUNCTION public.home_talk_about(p_talk_id uuid)
RETURNS TABLE (owner_id uuid, member_id uuid, headline text, kind text, listing_id uuid, tenancy_id uuid, is_open boolean)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
  SELECT COALESCE(l.owner_id, tn.landlord_id), t.member_id,
         COALESCE(l.headline, p.label || CASE WHEN u.label IN ('', 'Main') THEN '' ELSE ', ' || u.label END),
         COALESCE(l.kind, 'home'), t.listing_id, t.tenancy_id,
         CASE WHEN t.listing_id IS NOT NULL THEN public.home_talk_listing_ok(t.listing_id)
              ELSE tn.status = 'active' OR (tn.status = 'ended' AND tn.ended_at > now() - interval '90 days') END
    FROM public.home_talks t
    LEFT JOIN public.rental_listings l ON l.id = t.listing_id
    LEFT JOIN public.rental_tenancies tn ON tn.id = t.tenancy_id
    LEFT JOIN public.rental_properties p ON p.id = tn.property_id
    LEFT JOIN public.rental_units u ON u.id = tn.unit_id
   WHERE t.id = p_talk_id;
$fn$;
REVOKE ALL ON FUNCTION public.home_talk_about(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.home_talk_about(uuid) TO service_role;

-- home_talk_side, restated from 20261106182837. CHANGED: a tenancy's chat too.
CREATE OR REPLACE FUNCTION public.home_talk_side(p_talk_id uuid, p_uid uuid)
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
  SELECT CASE WHEN p_uid IS NULL THEN NULL
              WHEN a.member_id = p_uid THEN 'member'
              WHEN a.owner_id = p_uid THEN 'owner' END
    FROM public.home_talk_about(p_talk_id) a;
$fn$;
REVOKE ALL ON FUNCTION public.home_talk_side(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.home_talk_side(uuid, uuid) TO service_role;

-- The chat between a landlord and a tenant about their home, made on first use.
CREATE OR REPLACE FUNCTION public.rentals_open_home_talk(p_tenancy_id uuid)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_t public.rental_tenancies%ROWTYPE;
  v_id uuid;
BEGIN
  PERFORM public.require_feature('rentals');
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;
  IF public.is_caller_banned() THEN
    RAISE EXCEPTION 'account_restricted' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO v_t FROM public.rental_tenancies WHERE id = p_tenancy_id;
  IF NOT FOUND OR v_t.tenant_id IS NULL OR (v_uid <> v_t.landlord_id AND v_uid <> v_t.tenant_id)
     OR NOT (v_t.status = 'active' OR (v_t.status = 'ended' AND v_t.ended_at > now() - interval '90 days')) THEN
    RAISE EXCEPTION 'tenancy_not_found' USING ERRCODE = 'PT404';
  END IF;
  IF public.are_users_blocked(v_t.tenant_id, v_t.landlord_id) THEN
    RAISE EXCEPTION 'talk_blocked' USING ERRCODE = '42501';
  END IF;
  INSERT INTO public.home_talks (tenancy_id, member_id) VALUES (v_t.id, v_t.tenant_id)
  ON CONFLICT (tenancy_id) WHERE tenancy_id IS NOT NULL DO NOTHING;
  SELECT id INTO v_id FROM public.home_talks WHERE tenancy_id = v_t.id;
  RETURN v_id;
END;
$fn$;
REVOKE ALL ON FUNCTION public.rentals_open_home_talk(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rentals_open_home_talk(uuid) TO authenticated, service_role;

-- rentals_my_talks, rentals_talk_view and rentals_send_talk_message, restated. CHANGED: read through home_talk_about.
CREATE OR REPLACE FUNCTION public.rentals_my_talks()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid := (SELECT auth.uid());
BEGIN
  PERFORM public.require_feature('rentals');
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;
  RETURN COALESCE((
    SELECT jsonb_agg(row_to_json(x)::jsonb ORDER BY x.last_at DESC, x.talk_id)
      FROM (
        SELECT t.id AS talk_id,
               t.listing_id,
               t.tenancy_id,
               a.headline AS listing_headline,
               a.kind AS listing_kind,
               s.side,
               COALESCE(NULLIF(split_part(btrim((SELECT p.full_name FROM public.profiles p
                                                  WHERE p.user_id = CASE WHEN s.side = 'member' THEN a.owner_id ELSE t.member_id END)), ' ', 1), ''),
                        CASE WHEN s.side = 'member' THEN 'The owner' ELSE 'A member' END) AS other_label,
               last.created_at AS last_at,
               last.sender_side = s.side AS last_mine,
               last.created_at > COALESCE(CASE WHEN s.side = 'member' THEN t.member_read_at ELSE t.owner_read_at END, '-infinity'::timestamptz)
                 AND last.sender_side <> s.side AS unread
          FROM public.home_talks t
          CROSS JOIN LATERAL public.home_talk_about(t.id) a
          CROSS JOIN LATERAL (SELECT CASE WHEN t.member_id = v_uid THEN 'member' ELSE 'owner' END AS side) s
          CROSS JOIN LATERAL (
            SELECT m.created_at, m.sender_side FROM public.home_talk_messages m
             WHERE m.talk_id = t.id ORDER BY m.created_at DESC, m.id DESC LIMIT 1) last
         WHERE t.member_id = v_uid
            OR t.listing_id IN (SELECT l.id FROM public.rental_listings l WHERE l.owner_id = v_uid)
            OR t.tenancy_id IN (SELECT tn.id FROM public.rental_tenancies tn WHERE tn.landlord_id = v_uid)
         ORDER BY last.created_at DESC
         LIMIT 50) x), '[]'::jsonb);
END;
$fn$;
REVOKE ALL ON FUNCTION public.rentals_my_talks() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rentals_my_talks() TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.rentals_talk_view(p_talk_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  a record;
  v_side text;
  v_messages jsonb;
BEGIN
  PERFORM public.require_feature('rentals');
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;
  v_side := public.home_talk_side(p_talk_id, v_uid);
  IF v_side IS NULL THEN
    RAISE EXCEPTION 'talk_not_found' USING ERRCODE = 'PT404';
  END IF;
  SELECT * INTO a FROM public.home_talk_about(p_talk_id);
  SELECT COALESCE(jsonb_agg(jsonb_build_object('id', m.id, 'mine', m.sender_side = v_side, 'body', m.body, 'created_at', m.created_at)
                            ORDER BY m.created_at, m.id), '[]'::jsonb)
    INTO v_messages
    FROM public.home_talk_messages m WHERE m.talk_id = p_talk_id;
  RETURN jsonb_build_object(
    'talk_id', p_talk_id,
    'listing_id', a.listing_id,
    'tenancy_id', a.tenancy_id,
    'listing_headline', a.headline,
    'listing_kind', a.kind,
    'side', v_side,
    -- The other side's first name only (never a full name, photo or id).
    'other_label', COALESCE(NULLIF(split_part(btrim((SELECT p.full_name FROM public.profiles p
                                                      WHERE p.user_id = CASE WHEN v_side = 'member' THEN a.owner_id ELSE a.member_id END)), ' ', 1), ''),
                            CASE WHEN v_side = 'member' THEN 'The owner' ELSE 'A member' END),
    'open', COALESCE(a.is_open, false) AND NOT public.are_users_blocked(a.member_id, a.owner_id),
    'messages', v_messages);
END;
$fn$;
REVOKE ALL ON FUNCTION public.rentals_talk_view(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rentals_talk_view(uuid) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.rentals_send_talk_message(p_talk_id uuid, p_body text)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  t public.home_talks%ROWTYPE;
  a record;
  v_side text;
  v_body text := btrim(COALESCE(p_body, ''));
  v_id uuid;
  v_link text;
BEGIN
  PERFORM public.require_feature('rentals');
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;
  IF public.is_caller_banned() THEN
    RAISE EXCEPTION 'account_restricted' USING ERRCODE = '42501';
  END IF;
  -- Membership before any lock: a stranger never locks someone else's thread.
  v_side := public.home_talk_side(p_talk_id, v_uid);
  IF v_side IS NULL THEN
    RAISE EXCEPTION 'talk_not_found' USING ERRCODE = 'PT404';
  END IF;
  SELECT * INTO t FROM public.home_talks WHERE id = p_talk_id FOR UPDATE;
  SELECT * INTO a FROM public.home_talk_about(p_talk_id);
  IF a.is_open IS NOT TRUE THEN
    RAISE EXCEPTION 'talk_closed' USING ERRCODE = '22023', HINT = 'This home is not on Helpr right now.';
  END IF;
  IF public.are_users_blocked(a.member_id, a.owner_id) THEN
    RAISE EXCEPTION 'talk_blocked' USING ERRCODE = '42501';
  END IF;
  IF char_length(v_body) < 1 OR char_length(v_body) > 1000 THEN
    RAISE EXCEPTION 'invalid_message' USING ERRCODE = '22023', HINT = 'Write a message of up to 1,000 characters.';
  END IF;
  IF (SELECT count(*) FROM public.home_talk_messages m
       WHERE m.talk_id = t.id AND m.sender_id = v_uid AND m.created_at > now() - interval '1 hour') >= 30 THEN
    RAISE EXCEPTION 'message_rate_limited' USING ERRCODE = '42501', HINT = 'Slow down a little, then send again.';
  END IF;
  INSERT INTO public.home_talk_messages (talk_id, sender_id, sender_side, body)
  VALUES (t.id, v_uid, v_side, v_body)
  RETURNING id INTO v_id;
  -- The sender has read everything up to their own message.
  UPDATE public.home_talks
     SET member_read_at = CASE WHEN v_side = 'member' THEN now() ELSE member_read_at END,
         owner_read_at = CASE WHEN v_side = 'owner' THEN now() ELSE owner_read_at END
   WHERE id = t.id;
  v_link := public.home_talk_link(t.id);
  -- Tell the other side, at most once per 15 minutes, never with the words themselves.
  IF v_side = 'member' AND (t.owner_notified_at IS NULL OR t.owner_notified_at < now() - interval '15 minutes') THEN
    PERFORM public.declutter_notify(a.owner_id, 'info', 'New message about your home',
      CASE WHEN a.tenancy_id IS NOT NULL THEN format('Your tenant sent a message about %s.', a.headline)
           ELSE format('Someone sent a message about %s.', a.headline) END, v_link, v_uid);
    UPDATE public.home_talks SET owner_notified_at = now() WHERE id = t.id;
  ELSIF v_side = 'owner' AND (t.member_notified_at IS NULL OR t.member_notified_at < now() - interval '15 minutes') THEN
    PERFORM public.declutter_notify(t.member_id, 'info', 'New message about a home',
      CASE WHEN a.tenancy_id IS NOT NULL THEN format('Your landlord sent a message about %s.', a.headline)
           ELSE format('The owner of %s answered you.', a.headline) END, v_link, v_uid);
    UPDATE public.home_talks SET member_notified_at = now() WHERE id = t.id;
  END IF;
  RETURN v_id;
END;
$fn$;
REVOKE ALL ON FUNCTION public.rentals_send_talk_message(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rentals_send_talk_message(uuid, text) TO authenticated, service_role;

-- Where a chat opens. Messages works for both kinds and stays right when the listing is paused, rented or gone (HOM-21).
-- Its own parameter: ?talk= in Messages is a shop's chat.
CREATE OR REPLACE FUNCTION public.home_talk_link(p_talk_id uuid)
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path TO ''
AS $fn$
  SELECT '/messages?section=homes&home_talk=' || p_talk_id::text;
$fn$;
REVOKE ALL ON FUNCTION public.home_talk_link(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.home_talk_link(uuid) TO service_role;

-- Reminders for a Homes message nobody opened: the rule of sweep_shop_talk_reminders (20261206172129), line for line.
CREATE TABLE IF NOT EXISTS public.home_talk_reminder_sends (
  user_id uuid NOT NULL REFERENCES auth.users (id) ON DELETE CASCADE,
  message_id uuid NOT NULL REFERENCES public.home_talk_messages (id) ON DELETE CASCADE,
  talk_id uuid NOT NULL REFERENCES public.home_talks (id) ON DELETE CASCADE,
  rung smallint NOT NULL CHECK (rung IN (1, 2)),
  sent_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, message_id, rung)
);
CREATE INDEX IF NOT EXISTS home_talk_reminder_sends_day_idx ON public.home_talk_reminder_sends (user_id, talk_id, sent_at);
-- The two cascades when a message or a chat goes (the Shops twin needed both, 20261207110958).
CREATE INDEX IF NOT EXISTS home_talk_reminder_sends_message_id_idx ON public.home_talk_reminder_sends (message_id);
CREATE INDEX IF NOT EXISTS home_talk_reminder_sends_talk_id_idx ON public.home_talk_reminder_sends (talk_id);
ALTER TABLE public.home_talk_reminder_sends ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.home_talk_reminder_sends FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.home_talk_reminder_sends TO service_role;

DO $do$
BEGIN
  IF to_regprocedure('public.attach_unconfirmed_email_gate()') IS NOT NULL THEN
    PERFORM public.attach_unconfirmed_email_gate();
  END IF;
END
$do$;

CREATE OR REPLACE FUNCTION public.sweep_home_talk_reminders(p_now timestamptz DEFAULT now())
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
BEGIN
  IF public.unread_reminder_quiet(p_now) THEN
    RETURN 0;
  END IF;
  -- One row per (chat, recipient): the OLDEST message to them that is still unread and at least 15 minutes old.
  FOR r IN
    WITH msgs AS (
      SELECT t.id AS talk_id, m.id, m.created_at, m.sender_id, a.headline, a.is_open, a.member_id, a.owner_id,
             CASE WHEN m.sender_side = 'member' THEN 'owner' ELSE 'member' END AS to_side,
             CASE WHEN m.sender_side = 'member' THEN a.owner_id ELSE a.member_id END AS to_id,
             CASE WHEN m.sender_side = 'member' THEN t.owner_read_at ELSE t.member_read_at END AS read_at
        FROM public.home_talk_messages m
        JOIN public.home_talks t ON t.id = m.talk_id
        CROSS JOIN LATERAL public.home_talk_about(t.id) a
       WHERE m.created_at <= p_now - interval '15 minutes'
         AND m.created_at > p_now - interval '7 days'
    )
    SELECT DISTINCT ON (x.talk_id, x.to_id) x.*
      FROM msgs x
     WHERE x.to_id IS NOT NULL AND x.sender_id IS NOT NULL AND x.sender_id <> x.to_id
       AND (x.read_at IS NULL OR x.created_at > x.read_at)
       AND NOT EXISTS (SELECT 1 FROM public.home_talk_messages y
                        WHERE y.talk_id = x.talk_id AND y.sender_side = x.to_side AND y.created_at > x.created_at)
       AND NOT COALESCE(public.are_users_blocked(x.member_id, x.owner_id), false)
       AND x.is_open IS TRUE
       AND NOT public.is_test_subject(x.to_id)
       AND public.feature_enabled_for_user('rentals', x.to_id)
     ORDER BY x.talk_id, x.to_id, x.created_at
  LOOP
    IF NOT EXISTS (SELECT 1 FROM public.home_talk_reminder_sends s
                    WHERE s.user_id = r.to_id AND s.message_id = r.id AND s.rung = 1) THEN
      v_rung := 1;
    ELSIF r.created_at <= p_now - interval '2 hours'
      AND NOT EXISTS (SELECT 1 FROM public.home_talk_reminder_sends s
                       WHERE s.user_id = r.to_id AND s.message_id = r.id AND s.rung = 2)
      AND EXISTS (SELECT 1 FROM public.home_talk_reminder_sends s
                   WHERE s.user_id = r.to_id AND s.message_id = r.id AND s.rung = 1
                     AND s.sent_at <= p_now - interval '1 hour') THEN
      v_rung := 2;
    ELSE
      CONTINUE;
    END IF;
    CONTINUE WHEN (SELECT count(*) FROM public.home_talk_reminder_sends s
                    WHERE s.user_id = r.to_id AND s.talk_id = r.talk_id AND s.sent_at >= v_day_start) >= 2;
    INSERT INTO public.home_talk_reminder_sends (user_id, message_id, talk_id, rung, sent_at)
    VALUES (r.to_id, r.id, r.talk_id, v_rung, p_now)
    ON CONFLICT DO NOTHING;
    -- The two rungs differ in words, so an exact-duplicate filter never drops the second. Never the words themselves.
    PERFORM public.declutter_notify(r.to_id, 'info', 'Unread message about a home',
      'A message about ' || r.headline || CASE WHEN v_rung = 1 THEN ' is' ELSE ' is still' END
        || ' waiting for your answer. Open it to reply.',
      public.home_talk_link(r.talk_id), r.sender_id);
    v_sent := v_sent + 1;
  END LOOP;
  RETURN v_sent;
END;
$fn$;
REVOKE ALL ON FUNCTION public.sweep_home_talk_reminders(timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.sweep_home_talk_reminders(timestamptz) TO service_role;

DO $migrate$
DECLARE
  r        record;
  v_def    text;
  v_new    text;
BEGIN
  FOR r IN
    SELECT * FROM (VALUES
      (10, 'public.sweep_chat_unread_reminders(timestamp with time zone)',
$p$  v_shops integer;
$p$,
$q$  v_shops integer;
  v_homes integer;
$q$),
      (20, 'public.sweep_chat_unread_reminders(timestamp with time zone)',
$p$  RETURN jsonb_build_object('job_chats', v_jobs, 'declutter_chats', v_declutter, 'shop_chats', v_shops)
$p$,
$q$  -- CHANGED 20261228141836 (HOM-22): Homes chats.
  BEGIN
    v_homes := public.sweep_home_talk_reminders(p_now);
  EXCEPTION WHEN OTHERS THEN
    v_failed := array_append(v_failed, 'home_chats');
    PERFORM public.log_cron_defect('sweep_chat_unread_reminders', 'sweep_home_talk_reminders', SQLERRM, NULL);
  END;
  RETURN jsonb_build_object('job_chats', v_jobs, 'declutter_chats', v_declutter, 'shop_chats', v_shops, 'home_chats', v_homes)
$q$),
      -- A reported message in a tenancy's chat keeps the home's name, as a listing's keeps its headline.
      (30, 'public.report_message_party_and_copy()',
$p$    IF htm.id IS NULL OR htt.id IS NULL OR hl.id IS NULL THEN
$p$,
$q$    -- CHANGED 20261228141836 (HOM-23): a chat about a tenancy has no listing.
    IF htm.id IS NULL OR htt.id IS NULL OR (hl.id IS NULL AND htt.tenancy_id IS NULL) THEN
$q$),
      (40, 'public.report_message_party_and_copy()',
$p$    NEW.reported_content := left(concat_ws(E'\n',
      CASE WHEN hl.kind = 'sale' THEN 'Home for sale: ' ELSE 'Home for rent: ' END || hl.headline,
      CASE WHEN htm.sender_side = 'owner' THEN 'From the owner: ' ELSE 'From the member: ' END || htm.body), 4000);
$p$,
$q$    NEW.reported_content := left(concat_ws(E'\n',
      CASE WHEN htt.tenancy_id IS NOT NULL THEN 'A tenant and landlord chat'
           ELSE CASE WHEN hl.kind = 'sale' THEN 'Home for sale: ' ELSE 'Home for rent: ' END || hl.headline END,
      CASE WHEN htm.sender_side = 'owner' THEN 'From the owner: ' ELSE 'From the member: ' END || htm.body), 4000);
$q$),
      (50, 'public.export_my_data(uuid)',
$p$      WHERE t.member_id = v_uid OR t.listing_id IN (SELECT l.id FROM public.rental_listings l WHERE l.owner_id = v_uid)));
$p$,
$q$      WHERE t.member_id = v_uid OR t.listing_id IN (SELECT l.id FROM public.rental_listings l WHERE l.owner_id = v_uid)
         -- CHANGED 20261228141836 (HOM-23): a landlord's chats with their tenants.
         OR t.tenancy_id IN (SELECT tn.id FROM public.rental_tenancies tn WHERE tn.landlord_id = v_uid)));
$q$),
      (60, 'public.export_my_data(uuid)',
$p$         OR t.talk_id IN (SELECT ht.id FROM public.home_talks ht JOIN public.rental_listings l ON l.id = ht.listing_id
                           WHERE ht.member_id = v_uid OR l.owner_id = v_uid)));
$p$,
$q$         OR t.talk_id IN (SELECT ht.id FROM public.home_talks ht
                           WHERE public.home_talk_side(ht.id, v_uid) IS NOT NULL)));
$q$)
    ) AS t(ord, fn, old_text, new_text)
    ORDER BY ord
  LOOP
    IF to_regprocedure(r.fn) IS NULL THEN
      RAISE WARNING 'homes chats %: % does not exist, skipped', r.ord, r.fn;
      CONTINUE;
    END IF;
    v_def := pg_get_functiondef(to_regprocedure(r.fn));
    -- Already in (a replay): nothing is written twice.
    CONTINUE WHEN position(r.new_text in v_def) > 0;
    v_new := replace(v_def, r.old_text, r.new_text);
    IF v_new = v_def THEN
      RAISE EXCEPTION 'homes chats %: the text to change is not in %', r.ord, r.fn;
    END IF;
    EXECUTE v_new;
  END LOOP;
END
$migrate$;
