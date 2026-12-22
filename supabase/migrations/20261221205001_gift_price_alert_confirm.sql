-- FTU-1024 (audit 12-3): saved-gift price alerts wait for a tap in the address's own inbox.
--
-- BEFORE: anyone could type anyone's address and alerts started. NOW a sign-up is stored with confirmed_at null, and the
-- gift-price-alerts function mails it one link, "Confirm price alerts". Alerts and the reminder go only to rows with
-- confirmed_at set. A signed-in member using their own confirmed email needs no second step.
--   confirmed_at     when the inbox's owner said yes (null = nothing but the confirm email is ever sent)
--   confirm_sent_at  when the confirm email was queued (null = owed)
--   pending_items    a new list typed for an already confirmed address by someone not signed in to it; it replaces items
--                    only when the link is pressed, so nobody can swap another person's list
-- Addresses already signed up keep their alerts (confirmed_at = consent_at): they opted in under the earlier rule and
-- every email carries the stop link.
--
-- gift_price_alert_subscribe is restated from 20261121210818_gift_price_alerts.sql, its only earlier definition.
-- The existing cap of 3 sign-ups a day per address bounds the confirm emails too.
-- REPLAY-SAFE: the backfill runs only when the column is first added.
DO $do$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns
                  WHERE table_schema = 'public' AND table_name = 'gift_price_alerts' AND column_name = 'confirmed_at') THEN
    ALTER TABLE public.gift_price_alerts ADD COLUMN confirmed_at timestamptz;
    UPDATE public.gift_price_alerts SET confirmed_at = consent_at WHERE confirmed_at IS NULL;
  END IF;
END
$do$;
ALTER TABLE public.gift_price_alerts ADD COLUMN IF NOT EXISTS confirm_sent_at timestamptz;
ALTER TABLE public.gift_price_alerts ADD COLUMN IF NOT EXISTS pending_items jsonb
  CHECK (pending_items IS NULL OR (jsonb_typeof(pending_items) = 'array' AND jsonb_array_length(pending_items) BETWEEN 1 AND 60 AND pg_column_size(pending_items) <= 65536));
COMMENT ON COLUMN public.gift_price_alerts.confirmed_at IS 'When the address''s own inbox confirmed (FTU-1024). Null: only the confirm email may be sent.';
COMMENT ON COLUMN public.gift_price_alerts.confirm_sent_at IS 'When the confirm email was queued; null while one is owed.';
COMMENT ON COLUMN public.gift_price_alerts.pending_items IS 'A new list waiting for the confirm link; replaces items when it is pressed.';

CREATE OR REPLACE FUNCTION public.gift_price_alert_subscribe(p_email text, p_items jsonb, p_consent boolean)
RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_email text := lower(btrim(COALESCE(p_email, '')));
  v_uid uuid := (SELECT auth.uid());
  v_headers jsonb;
  v_addr text;
  v_bucket text;
  v_email_bucket text;
  v_hour_total integer;
  v_items jsonb := '[]'::jsonb;
  v_seen text[] := '{}';
  v_el jsonb;
  v_href text;
  v_name text;
  v_guide text;
  v_old public.gift_price_alerts%ROWTYPE;
  v_seed boolean;
  v_own_address boolean := false;
  v_confirmed boolean;
  v_url text;
  v_key text;
  v_exists boolean;
BEGIN
  IF p_consent IS NOT TRUE THEN
    RAISE EXCEPTION 'no_consent' USING ERRCODE = '22023';
  END IF;
  IF length(v_email) < 3 OR length(v_email) > 254 OR v_email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[a-z]{2,}$' THEN
    RAISE EXCEPTION 'bad_email' USING ERRCODE = '22023';
  END IF;

  -- Rate limit (a refused or invalid request rolls back with its hit; only saved sign-ups count).
  BEGIN
    v_headers := nullif(current_setting('request.headers', true), '')::jsonb;
  EXCEPTION WHEN others THEN
    v_headers := NULL;  -- no headers (a direct SQL call): the address bucket is 'no-address'
  END;
  v_addr := nullif(btrim(reverse(split_part(reverse(COALESCE(v_headers->>'x-forwarded-for', '')), ',', 1))), '');
  IF v_addr LIKE '%:%' THEN
    BEGIN
      v_addr := 'v6net:' || host(network(set_masklen(v_addr::inet, 64)));
    EXCEPTION WHEN others THEN
      v_addr := v_addr;  -- not a valid address: its own bucket
    END;
  END IF;
  v_bucket := md5('gift-price-alert:' || COALESCE(v_addr, 'no-address'));
  v_email_bucket := md5('gift-price-alert-email:' || v_email);
  DELETE FROM public.gift_price_alert_hits WHERE hit_at < now() - interval '1 day';
  SELECT count(*) INTO v_hour_total FROM public.gift_price_alert_hits WHERE hit_at > now() - interval '1 hour' AND bucket <> v_email_bucket;
  IF (SELECT count(*) FROM public.gift_price_alert_hits WHERE bucket = v_bucket AND hit_at > now() - interval '1 hour') >= 5
     OR (SELECT count(*) FROM public.gift_price_alert_hits WHERE bucket = v_email_bucket AND hit_at > now() - interval '1 day') >= 3
     OR v_hour_total >= 5000 THEN
    RAISE EXCEPTION 'rate_limited' USING ERRCODE = 'P0001';
  END IF;
  INSERT INTO public.gift_price_alert_hits (bucket) VALUES (v_bucket), (v_email_bucket);

  -- The items: well-formed ones only, each link once, at most 60.
  IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' THEN
    RAISE EXCEPTION 'no_items' USING ERRCODE = '22023';
  END IF;
  FOR v_el IN SELECT e FROM jsonb_array_elements(p_items) AS t(e) LIMIT 200 LOOP
    EXIT WHEN jsonb_array_length(v_items) >= 60;
    CONTINUE WHEN jsonb_typeof(v_el) <> 'object';
    v_href := v_el->>'href';
    CONTINUE WHEN v_href IS NULL OR length(v_href) > 500 OR v_href !~ '^https://[^[:space:]<>"]+$' OR v_href = ANY (v_seen);
    v_name := btrim(regexp_replace(COALESCE(v_el->>'name', ''), '[\u0001-\u001F\u007F-\u009F­؜᠎​-‏‪-‮⁠-⁩﻿]', '', 'g'));
    CONTINUE WHEN length(v_name) = 0;
    v_name := left(v_name, 120);
    v_guide := v_el->>'guide';
    IF v_guide IS NOT NULL AND v_guide !~ '^[a-z0-9-]{1,60}$' THEN
      v_guide := NULL;
    END IF;
    v_seen := v_seen || v_href;
    v_items := v_items || jsonb_build_array(jsonb_strip_nulls(jsonb_build_object('href', v_href, 'name', v_name, 'guide', v_guide)));
  END LOOP;
  IF jsonb_array_length(v_items) = 0 THEN
    RAISE EXCEPTION 'no_items' USING ERRCODE = '22023';
  END IF;

  -- Test data, by the address only: a seed profile's address, a fixture inbox, a reserved test domain.
  v_seed := EXISTS (SELECT 1 FROM public.profiles p WHERE lower(p.email) = v_email AND p.is_seed IS TRUE)
    OR COALESCE(public.is_fixture_email(v_email), false)
    OR v_email ~ '@([a-z0-9-]+\.)*(example\.(com|net|org)|[a-z0-9-]+\.(test|example|invalid|localhost)|test|example|invalid|localhost)$';

  SELECT * INTO v_old FROM public.gift_price_alerts WHERE email = v_email FOR UPDATE;
  v_exists := FOUND;
  IF v_uid IS NOT NULL THEN
    SELECT EXISTS (SELECT 1 FROM auth.users u WHERE u.id = v_uid AND lower(u.email) = v_email AND u.email_confirmed_at IS NOT NULL)
      INTO v_own_address;
  END IF;
  IF v_exists AND v_old.unsubscribed_at IS NOT NULL THEN
    -- Only the address's own signed-in owner turns an unsubscribed address back on.
    IF NOT v_own_address THEN
      -- Not an error: an error would roll back this request's rate-limit hits and make asking free.
      RETURN jsonb_build_object('items', 0, 'was_unsubscribed', true);
    END IF;
  END IF;
  IF v_exists THEN
    -- Keep, for a gift still on the list, the sender's marks (price, seen, alerted): never the same drop twice.
    SELECT COALESCE(jsonb_agg(n.e || COALESCE(jsonb_strip_nulls(jsonb_build_object('price', o.e->'price', 'seen', o.e->'seen', 'alerted', o.e->'alerted')), '{}'::jsonb) ORDER BY n.ord), '[]'::jsonb)
      INTO v_items
      FROM jsonb_array_elements(v_items) WITH ORDINALITY AS n(e, ord)
      LEFT JOIN LATERAL (
        SELECT x AS e FROM jsonb_array_elements(v_old.items) AS y(x) WHERE x->>'href' = n.e->>'href' LIMIT 1
      ) o ON true;
    -- CHANGED (FTU-1024): the signed-in owner of the address changes the list at once. Anyone else's change waits, off to
    -- the side when the list is already confirmed, until the link in the confirm email is pressed.
    IF v_own_address THEN
      UPDATE public.gift_price_alerts
         SET items = v_items, pending_items = NULL, consent_at = now(), confirmed_at = COALESCE(confirmed_at, now()),
             unsubscribed_at = NULL, is_seed = v_seed, updated_at = now()
       WHERE id = v_old.id;
    ELSIF v_old.confirmed_at IS NOT NULL THEN
      UPDATE public.gift_price_alerts
         SET pending_items = v_items, confirm_sent_at = NULL, updated_at = now()
       WHERE id = v_old.id;
    ELSE
      UPDATE public.gift_price_alerts
         SET items = v_items, consent_at = now(), confirm_sent_at = NULL, is_seed = v_seed, updated_at = now()
       WHERE id = v_old.id;
    END IF;
  ELSE
    INSERT INTO public.gift_price_alerts (email, items, consent_at, confirmed_at, is_seed)
    VALUES (v_email, v_items, now(), CASE WHEN v_own_address THEN now() END, v_seed);
  END IF;
  v_confirmed := v_own_address;
  IF NOT v_confirmed AND EXISTS (SELECT 1 FROM pg_namespace WHERE nspname = 'net') THEN
    -- Ask the sender to mail the confirm link now. A missed call is caught up by its next scheduled run.
    v_url := public.get_supabase_url();
    v_key := public.get_service_role_key();
    IF v_url IS NOT NULL AND v_key IS NOT NULL THEN
      PERFORM net.http_post(
        url := v_url || '/functions/v1/gift-price-alerts',
        headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer ' || v_key),
        body := jsonb_build_object('confirm_only', true),
        timeout_milliseconds := 60000
      );
    END IF;
  END IF;
  RETURN jsonb_build_object('items', jsonb_array_length(v_items), 'confirm', NOT v_confirmed);
END;
$fn$;
REVOKE ALL ON FUNCTION public.gift_price_alert_subscribe(text, jsonb, boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.gift_price_alert_subscribe(text, jsonb, boolean) TO anon, authenticated, service_role;
